/**
 * Månadsmedel ur kvartsrutnät.
 *
 * - Aritmetiskt medel: medelvärdet av alla kvartar med pris i månaden. Med timpriser (före okt 2025) är
 *   det exakt samma sak som medelvärdet av timpriserna, eftersom varje timme ger fyra lika kvartar.
 * - Volymvägt medel: Σ(pris × energi) / Σ(energi), där energi = last (MW) × 0,25 h för varje kvart som
 *   har både pris och last. Kvartar som saknar last räknas inte; andelen redovisas som `loadCoverage`.
 * - Schablonprofilvägt medel: som volymvägt, men vägt med schablonavräkningens förbrukningsprofil för elområdet
 *   (Mimer/eSett, se profiles.ts). Det är det pris som schablonavräknade kunders förbrukning mötte.
 * - Öre/kWh: pris (EUR/MWh) × dagens EUR/SEK-kurs / 10, räknat kvart för kvart med kursen för
 *   leveransdygnet (svensk tid) innan medelvärdesbildningen.
 */
import { SLOT_MS, localDate } from '../../src/lib/time.ts';

export interface MonthAggregate {
  arithmeticEur: number | null;
  volumeWeightedEur: number | null;
  arithmeticOre: number | null;
  volumeWeightedOre: number | null;
  /** Antal kvartar i månaden (sommartid ger 2 976 − 4 eller + 4). */
  slots: number;
  /** Kvartar med pris. */
  priceSlots: number;
  /** Andel av kvartarna med pris som också har last. */
  loadCoverage: number;
  /** Total last under kvartarna med pris och last, GWh. */
  loadGWh: number;
  profileWeightedEur: number | null;
  profileWeightedOre: number | null;
  /** Andel av kvartarna med pris som också har schablonprofil. */
  profileCoverage: number;
  /** Schablonförbrukning under kvartarna med pris och profil, GWh. */
  profileGWh: number;
  /** Lägsta och högsta kvarts-/timpris, EUR/MWh. */
  minEur: number | null;
  maxEur: number | null;
}

const round = (v: number, d: number) => {
  const f = 10 ** d;
  return Math.round(v * f) / f;
};

export function aggregateMonth(
  from: number,
  prices: Float64Array,
  load: Float64Array,
  fxForDate: (date: string) => number,
  profile: Float64Array = new Float64Array(prices.length).fill(NaN),
): MonthAggregate {
  if (prices.length !== load.length || prices.length !== profile.length) throw new Error('Rutnäten har olika längd');
  let n = 0;
  let sumEur = 0;
  let sumOre = 0;
  let withLoad = 0;
  let energy = 0;
  let wEur = 0;
  let wOre = 0;
  let withProfile = 0;
  let pEnergy = 0;
  let pEur = 0;
  let pOre = 0;
  let min = Infinity;
  let max = -Infinity;
  let day = '';
  let rate = NaN;
  for (let i = 0; i < prices.length; i++) {
    const p = prices[i]!;
    if (Number.isNaN(p)) continue;
    const t = from + i * SLOT_MS;
    const d = localDate(t);
    if (d !== day) {
      day = d;
      rate = fxForDate(d);
    }
    const ore = (p * rate) / 10;
    n++;
    sumEur += p;
    sumOre += ore;
    if (p < min) min = p;
    if (p > max) max = p;
    const l = load[i]!;
    if (!Number.isNaN(l) && l > 0) {
      const e = l * 0.25; // MWh
      withLoad++;
      energy += e;
      wEur += p * e;
      wOre += ore * e;
    }
    const pe = profile[i]!;
    if (!Number.isNaN(pe) && pe > 0) {
      withProfile++;
      pEnergy += pe;
      pEur += p * pe;
      pOre += ore * pe;
    }
  }
  return {
    arithmeticEur: n ? round(sumEur / n, 3) : null,
    volumeWeightedEur: energy ? round(wEur / energy, 3) : null,
    arithmeticOre: n ? round(sumOre / n, 3) : null,
    volumeWeightedOre: energy ? round(wOre / energy, 3) : null,
    slots: prices.length,
    priceSlots: n,
    loadCoverage: n ? round(withLoad / n, 4) : 0,
    loadGWh: round(energy / 1000, 1),
    profileWeightedEur: pEnergy ? round(pEur / pEnergy, 3) : null,
    profileWeightedOre: pEnergy ? round(pOre / pEnergy, 3) : null,
    profileCoverage: n ? round(withProfile / n, 4) : 0,
    profileGWh: round(pEnergy / 1000, 1),
    minEur: n ? min : null,
    maxEur: n ? max : null,
  };
}
