/**
 * Hämtar day-ahead-priser och faktisk last för SE1–SE4 från ENTSO-E, schablonavräkningens förbrukningsprofil och
 * schablonavräkningspriser från Mimer (t.o.m. 2023-10) och eSett (därefter) samt EUR/SEK från Riksbanken, och skriver
 * månadsmedel till src/data/monthly.json.
 *
 * Kontroll: det schablonprofilvägda medlet jämförs med de officiella schablonavräkningspriserna. eSett (EUR) ska
 * stämma på några hundradelar; Mimer anger SEK omräknat med en annan kurs än Riksbankens, så där tillåts mer.
 *
 *   npm run fetch:data                 # uppdatera: de senaste 3 månaderna + saknade månader
 *   npm run fetch:data -- --all        # hämta om allt från 2015-01
 *   npm run fetch:data -- --from 2024-01
 *
 * Kräver ENTSOE_TOKEN (säkerhetstoken från ENTSO-E Transparency Platform).
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ZONES, type Zone, fetchEntsoe, loadUrl, parsePeriods, priceUrl, toSlots, NoDataError } from './lib/entsoe.ts';
import { fetchFx, fxLookup, FX_SERIES } from './lib/riksbank.ts';
import { aggregateMonth } from './lib/aggregate.ts';
import {
  ESETT_FROM_MONTH,
  type EnergyRecord,
  energyToSlots,
  fetchEsettPrices,
  fetchEsettProfile,
  fetchMimerPrices,
  fetchMimerProfile,
} from './lib/profiles.ts';
import { SLOT_MS, localDate, localMonth, monthRange, monthsBetween } from '../src/lib/time.ts';
import type { MonthRow, PriceData } from '../src/lib/types.ts';

const OUT = fileURLToPath(new URL('../src/data/monthly.json', import.meta.url));
const FIRST_MONTH = '2015-01';
const REFRESH_MONTHS = 3;
const CONCURRENCY = 4;

const args = process.argv.slice(2);
const all = args.includes('--all');
const fromIdx = args.indexOf('--from');
const fromArg = fromIdx >= 0 ? args[fromIdx + 1] : undefined;

async function readExisting(): Promise<PriceData | null> {
  try {
    return JSON.parse(await readFile(OUT, 'utf8')) as PriceData;
  } catch {
    return null;
  }
}

async function fetchPeriods(url: string, tag: 'price.amount' | 'quantity') {
  try {
    return parsePeriods(await fetchEntsoe(url), tag);
  } catch (e) {
    if (e instanceof NoDataError) return [];
    throw e;
  }
}

async function pool<T>(items: T[], n: number, fn: (item: T) => Promise<void>) {
  let i = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (i < items.length) await fn(items[i++]!);
    }),
  );
}

async function main() {
  const now = Date.now();
  const currentMonth = localMonth(now);
  const existing = all ? null : await readExisting();
  const allMonths = monthsBetween(FIRST_MONTH, currentMonth);

  let wanted: string[];
  if (fromArg) wanted = allMonths.filter((m) => m >= fromArg);
  else if (!existing) wanted = allMonths;
  else {
    const have = new Set(existing.rows.filter((r) => r.complete).map((r) => `${r.zone}|${r.month}`));
    const recent = allMonths.slice(-REFRESH_MONTHS);
    wanted = allMonths.filter((m) => recent.includes(m) || Object.keys(ZONES).some((z) => !have.has(`${z}|${m}`)));
  }
  console.log(`Hämtar ${wanted.length} månader × ${Object.keys(ZONES).length} elområden (${wanted[0]} – ${wanted.at(-1)})`);

  const [fxFrom] = monthRange(wanted[0]!);
  const fx = await fetchFx(localDate(fxFrom - 10 * 86400_000), localDate(now));
  const rateFor = fxLookup(fx);

  const rows = new Map<string, MonthRow>();
  for (const r of existing?.rows ?? []) rows.set(`${r.zone}|${r.month}`, r);

  // ENTSO-E tar ~10 s per anrop oavsett längd, så vi hämtar ett år åt gången (API:ets maxintervall)
  // per elområde och delar sedan upp kvartsrutnätet i månader.
  const years = [...new Set(wanted.map((m) => m.slice(0, 4)))];
  const jobs = years.flatMap((year) => (Object.keys(ZONES) as Zone[]).map((zone) => ({ zone, year })));
  let done = 0;
  const problems: string[] = [];
  let maxMimerDev = 0;
  await pool(jobs, CONCURRENCY, async ({ zone, year }) => {
    const yearMonths = wanted.filter((m) => m.startsWith(year));
    const [from] = monthRange(yearMonths[0]!);
    const [, to] = monthRange(yearMonths.at(-1)!);
    const esettStart = monthRange(ESETT_FROM_MONTH)[0];
    const needMimer = yearMonths.some((m) => m < ESETT_FROM_MONTH);
    const needEsett = yearMonths.some((m) => m >= ESETT_FROM_MONTH);
    const [pp, lp, mimerProfile, esettProfile, mimerPrices, esettPrices] = await Promise.all([
      fetchPeriods(priceUrl(zone, from, to), 'price.amount'),
      fetchPeriods(loadUrl(zone, from, to), 'quantity'),
      needMimer ? fetchMimerProfile(zone, from, Math.min(to, esettStart)) : Promise.resolve([] as EnergyRecord[]),
      needEsett ? fetchEsettProfile(zone, Math.max(from, esettStart), to) : Promise.resolve([] as EnergyRecord[]),
      needMimer
        ? fetchMimerPrices(zone, yearMonths[0]!, yearMonths.filter((m) => m < ESETT_FROM_MONTH).at(-1)!)
        : Promise.resolve(new Map<string, number>()),
      needEsett ? fetchEsettPrices(zone, Math.max(from, esettStart), to) : Promise.resolve(new Map()),
    ]);
    const prices = toSlots(pp, from, to);
    const load = toSlots(lp, from, to);
    // Mimer före eSett-starten, eSett därefter (överlapp undviks genom att filtrera på tid).
    const profile = energyToSlots(
      [...mimerProfile.filter((r) => r.start < esettStart), ...esettProfile.filter((r) => r.start >= esettStart)],
      from,
      to,
    );
    for (const month of yearMonths) {
      const [mFrom, mTo] = monthRange(month);
      const a = Math.round((mFrom - from) / SLOT_MS);
      const b = Math.round((mTo - from) / SLOT_MS);
      const agg = aggregateMonth(mFrom, prices.subarray(a, b), load.subarray(a, b), rateFor, profile.subarray(a, b));
      if (agg.priceSlots === 0) {
        if (month !== currentMonth) console.warn(`  Varning: inga priser för ${zone} ${month}`);
        rows.delete(`${zone}|${month}`);
        continue;
      }
      const complete = mTo <= now && agg.priceSlots === agg.slots;
      if (mTo <= now && !complete) console.warn(`  Varning: ${zone} ${month} saknar pris för ${agg.slots - agg.priceSlots} kvartar`);
      if (agg.loadCoverage < 0.98) console.warn(`  Varning: ${zone} ${month} har last för ${(agg.loadCoverage * 100).toFixed(1)} % av kvartarna`);
      if (agg.minEur! < -1000 || agg.maxEur! > 5000) throw new Error(`Orimligt pris ${zone} ${month}: ${agg.minEur}…${agg.maxEur}`);
      if (complete && agg.profileCoverage < 0.98) console.warn(`  Varning: ${zone} ${month} har schablonprofil för ${(agg.profileCoverage * 100).toFixed(1)} % av kvartarna`);
      const es = esettPrices.get(month);
      const mimerSek = mimerPrices.get(month);
      // eSett publicerar ett preliminärt löpande pris för pågående månad – spara bara slutliga (hela månader).
      const settlementPriceEur = complete ? (es?.priceEur ?? null) : null;
      const settlementPriceOre = !complete ? null : es ? Math.round(es.priceSek * 100) / 1000 : mimerSek != null ? Math.round(mimerSek * 100) / 1000 : null;
      // Kontroll mot de officiella schablonavräkningspriserna (bara hela månader med full profil).
      if (complete && agg.profileCoverage === 1 && agg.profileWeightedEur != null) {
        if (es) {
          // De flesta månader stämmer på hundradelen. Enstaka avviker 0,2–0,4 % utan avvikande kvartar i profilen –
          // troligen reviderad profil efter att eSett räknade priset (ej bekräftat). Över 1 % stoppar körningen.
          const diff = Math.abs(agg.profileWeightedEur - es.priceEur);
          const msg = `${zone} ${month}: schablonprofilvägt ${agg.profileWeightedEur} EUR/MWh, eSett ${es.priceEur}`;
          if (diff > Math.max(0.5, Math.abs(es.priceEur) * 0.01)) problems.push(msg);
          else if (diff > Math.max(0.05, Math.abs(es.priceEur) * 0.002)) console.warn(`  Varning: ${msg}`);
        } else if (mimerSek != null) {
          const ours = agg.profileWeightedOre! * 10;
          const rel = Math.abs(ours / mimerSek - 1);
          if (rel > 0.1 && Math.abs(ours - mimerSek) > 20) problems.push(`${zone} ${month}: schablonprofilvägt ${ours.toFixed(1)} SEK/MWh, Mimer ${mimerSek}`);
          else if (rel > 0.03 && Math.abs(ours - mimerSek) > 5) console.warn(`  Varning: ${zone} ${month} avviker ${(rel * 100).toFixed(1)} % från Mimers schablonavräkningspris (${ours.toFixed(1)} mot ${mimerSek} SEK/MWh)`);
          maxMimerDev = Math.max(maxMimerDev, rel);
        }
      }
      rows.set(`${zone}|${month}`, { zone, month, ...agg, settlementPriceOre, settlementPriceEur, complete });
    }
    done++;
    console.log(`  ${zone} ${year} klart (${done}/${jobs.length})`);
  });

  if (maxMimerDev) console.log(`Största avvikelse mot Mimers schablonavräkningspris: ${(maxMimerDev * 100).toFixed(2)} %`);
  if (problems.length) {
    throw new Error(`Schablonprofilvägt medel stämmer inte med de officiella schablonavräkningspriserna:\n  ${problems.join('\n  ')}`);
  }

  const sorted = [...rows.values()].sort((a, b) => a.zone.localeCompare(b.zone) || a.month.localeCompare(b.month));
  const data: PriceData = {
    meta: {
      title: 'Elpriser per elområde – månadsmedel',
      fetchedAt: new Date(now).toISOString(),
      sources: [
        {
          name: 'ENTSO-E Transparency Platform – Day-ahead Prices (12.1.D)',
          url: 'https://transparency.entsoe.eu/',
          api: 'web-api.tp.entsoe.eu/api?documentType=A44&in_Domain=<EIC>&out_Domain=<EIC>',
          license: 'ENTSO-E Transparency Platform, villkor för återanvändning',
        },
        {
          name: 'ENTSO-E Transparency Platform – Actual Total Load (6.1.A)',
          url: 'https://transparency.entsoe.eu/',
          api: 'web-api.tp.entsoe.eu/api?documentType=A65&processType=A16&outBiddingZone_Domain=<EIC>',
          license: 'ENTSO-E Transparency Platform, villkor för återanvändning',
        },
        {
          name: 'Svenska kraftnät, Mimer – förbrukningsprofiler och schablonavräkningspriser (t.o.m. okt 2023)',
          url: 'https://mimer.svk.se/',
          api: 'mimer.svk.se/ConsumptionProfile/DownloadText?groupByType=0&periodFrom=<från>&periodTo=<till>&networkAreaIdString=SN<1–4>',
          license: 'Svenska kraftnät (ingen licens angiven)',
        },
        {
          name: 'eSett Open Data – Load Profile (EXP18) och Reconciliation Prices (EXP17) (fr.o.m. nov 2023)',
          url: 'https://opendata.esett.com/load_profile',
          api: 'api.opendata.esett.com/EXP18/LoadProfile?start=<från>&end=<till>&mba=<EIC>',
          license: 'eSett Open Data (offentlig, ingen licens angiven)',
        },
        {
          name: `Sveriges riksbank – växelkurs EUR/SEK (${FX_SERIES})`,
          url: 'https://www.riksbank.se/sv/statistik/rantor-och-valutakurser/',
          api: `api.riksbank.se/swea/v1/Observations/${FX_SERIES}/<från>/<till>`,
          license: 'Riksbanken, öppna data',
        },
      ],
      notes: [
        'Månader räknas i svensk tid (Europe/Stockholm).',
        'Aritmetiskt medel = medelvärdet av alla kvarts-/timpriser i månaden (timpriser fram till 30 sep 2025, därefter kvartspriser).',
        'Lastvägt medel = Σ(pris × last) / Σ(last), med elområdets faktiska totala last (ENTSO-E 6.1.A) som vikt. Kvartar utan lastdata vägs inte in.',
        'Schablonprofilvägt medel = Σ(pris × schablonförbrukning) / Σ(schablonförbrukning), med schablonavräkningens förbrukningsprofil för elområdet (Svenska kraftnät/Mimer t.o.m. okt 2023, eSett därefter). Det motsvarar det spotpris som schablonavräknade kunders förbrukning mötte och kontrolleras mot de officiella schablonavräkningspriserna.',
        'Öre/kWh = EUR/MWh × Riksbankens EUR/SEK-kurs för leveransdygnet / 10 (helgdagar: senaste bankdagens kurs). Nord Pools egna SEK-priser använder en annan kurs och kan avvika något.',
        'Moms och elhandlarens påslag läggs på i webbläsaren: (spotpris + påslag) × 1,25. Energiskatt, elnät och elcertifikat ingår inte.',
      ],
    },
    rows: sorted,
  };
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(data, null, 1) + '\n');
  console.log(`Skrev ${sorted.length} rader till ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
