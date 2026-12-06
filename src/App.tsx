import { useEffect, useMemo, useState } from 'react';
import data from './data/monthly.json';
import type { PriceData, Zone } from './lib/types.ts';
import { ZONE_LIST } from './lib/types.ts';
import { MAX_SERIES, MEASURES, type Measure, VAT, consumerPrice, indexRows, measureInfo, spotOre } from './lib/prices.ts';
import { type InvoiceState, invoiceExVat, loadInvoice, saveInvoice } from './lib/invoice.ts';
import InvoiceComparison from './components/InvoiceComparison.tsx';
import { fmt1, fmtPct, monthLabel } from './lib/format.ts';
import PriceChart, { type ChartTheme } from './components/PriceChart.tsx';

const priceData = data as PriceData;

// Kategoriska färger (validerad ordning, ljust/mörkt). Färgen följer elområdet, aldrig ordningen i urvalet.
const ZONE_COLORS: Record<'light' | 'dark', Record<Zone, string>> = {
  light: { SE1: '#257de0', SE2: '#f47230', SE3: '#00b894', SE4: '#f2a600' },
  dark: { SE1: '#338ced', SE2: '#e76624', SE3: '#00a888', SE4: '#d28e05' },
};

function useDarkMode() {
  const q = '(prefers-color-scheme: dark)';
  const [dark, setDark] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setDark(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return dark;
}

/** Läser urvalet från URL:en så att en vy kan delas: ?omr=SE3,SE4&matt=a,v,s&moms=1&paslag=5 */
function initialState() {
  const p = new URLSearchParams(window.location.search);
  const zones = (p.get('omr')?.split(',').filter((z): z is Zone => ZONE_LIST.includes(z as Zone)) ?? []) as Zone[];
  const mm = p.get('matt')?.split(',') ?? ['a', 'v', 's'];
  let measures = MEASURES.filter((m) => mm.includes(m.code)).map((m) => m.id);
  if (!measures.length) measures = MEASURES.map((m) => m.id);
  let zs = zones.length ? zones : (['SE3'] as Zone[]);
  while (zs.length * measures.length > MAX_SERIES) zs = zs.slice(0, -1);
  const markup = Number((p.get('paslag') ?? '0').replace(',', '.'));
  return {
    zones: zs,
    measures,
    vat: p.get('moms') === '1',
    markupText: Number.isFinite(markup) && markup !== 0 ? String(markup).replace('.', ',') : '0',
  };
}

function toggle<T>(list: T[], item: T, order: T[]): T[] {
  const next = list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
  return order.filter((x) => next.includes(x));
}

function downloadCsv(filename: string, rows: string[][]) {
  const csv = '﻿' + rows.map((r) => r.map((c) => (/[;"\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function App() {
  const init = useMemo(initialState, []);
  const [zones, setZones] = useState<Zone[]>(init.zones);
  const [measures, setMeasures] = useState<Measure[]>(init.measures);
  const [vat, setVat] = useState(init.vat);
  const [markupText, setMarkupText] = useState(init.markupText);
  const [showTable, setShowTable] = useState(false);
  const [invoice, setInvoice] = useState<InvoiceState>(loadInvoice);
  useEffect(() => saveInvoice(invoice), [invoice]);
  const dark = useDarkMode();

  const parsedMarkup = Number(markupText.replace(',', '.').trim() || '0');
  const markupValid = Number.isFinite(parsedMarkup) && parsedMarkup >= 0 && parsedMarkup < 1000;
  const markup = markupValid ? parsedMarkup : 0;
  const opts = useMemo(() => ({ vat, markup }), [vat, markup]);

  const { byZone, months } = useMemo(() => indexRows(priceData.rows), []);

  useEffect(() => {
    const p = new URLSearchParams();
    p.set('omr', zones.join(','));
    p.set('matt', measures.map((m) => measureInfo(m).code).join(','));
    if (vat) p.set('moms', '1');
    if (markup) p.set('paslag', String(markup));
    window.history.replaceState(null, '', `${window.location.pathname}?${p}`);
  }, [zones, measures, vat, markup]);

  const theme: ChartTheme = useMemo(
    () =>
      dark
        ? { zone: ZONE_COLORS.dark, text: '#efefef', muted: '#9c9c9c', grid: '#383838', surface: '#222222' }
        : { zone: ZONE_COLORS.light, text: '#191919', muted: '#666666', grid: '#e4e4e4', surface: '#ffffff' },
    [dark],
  );

  const unit = `öre/kWh${vat ? ' inkl. moms' : ' exkl. moms'}${markup ? `, inkl. påslag ${fmt1(markup)} öre` : ''}`;
  const latestComplete = (z: Zone) => [...(byZone.get(z)?.values() ?? [])].filter((r) => r.complete).at(-1);

  // Fakturan ritas på samma bas som linjerna: exkl. moms inkl. påslag, × 1,25 om moms är vald.
  const invoiceSeries = useMemo(() => {
    if (!invoice.entries.length) return null;
    const values = new Map(invoice.entries.map((e) => [e.month, invoiceExVat(e.price, invoice, markup) * (vat ? 1 + VAT : 1)]));
    return { label: `Din faktura (${invoice.zone})`, values };
  }, [invoice, markup, vat]);
  const seriesBudget = MAX_SERIES - (invoiceSeries ? 1 : 0);
  const canAddZone = (zones.length + 1) * measures.length <= seriesBudget;
  const canAddMeasure = zones.length * (measures.length + 1) <= seriesBudget;

  const tableMonths = [...months].reverse();
  type Col = { zone: Zone; measure: Measure | 'official'; label: string };
  const columns: Col[] = zones.flatMap((z) => [
    ...measures.map((m) => ({ zone: z, measure: m as Col['measure'], label: `${z} ${measureInfo(m).short}` })),
    ...(measures.includes('profileWeighted') ? [{ zone: z, measure: 'official' as const, label: `${z} schablonavr.pris` }] : []),
  ]);
  const cell = (z: Zone, month: string, m: Col['measure']) => {
    const r = byZone.get(z)?.get(month);
    if (!r) return null;
    return consumerPrice(m === 'official' ? r.settlementPriceOre : spotOre(r, m), opts);
  };

  const csv = () =>
    downloadCsv('elpriser-manadsmedel.csv', [
      ['Månad', ...columns.map((c) => `${c.label} (${unit})`), ...zones.flatMap((z) => [`${z} lasttäckning`, `${z} profiltäckning`])],
      ...tableMonths.map((month) => [
        month,
        ...columns.map((c) => {
          const v = cell(c.zone, month, c.measure);
          return v == null ? '' : v.toFixed(2).replace('.', ',');
        }),
        ...zones.flatMap((z) => {
          const r = byZone.get(z)?.get(month);
          return r ? [String(r.loadCoverage).replace('.', ','), String(r.profileCoverage).replace('.', ',')] : ['', ''];
        }),
      ]),
    ]);

  // Bara hela månader: den pågående månaden saknar naturligt last för de kommande dygnen.
  const completeCoverage = zones.flatMap((z) => [...(byZone.get(z)?.values() ?? [])].filter((r) => r.complete).map((r) => r.loadCoverage));
  const minCoverage = completeCoverage.length ? Math.min(...completeCoverage) : 1;
  const anyLowCoverage = minCoverage < 0.98;

  return (
    <div className="page">
      <header>
        <h1>Elpriser i Sverige</h1>
        <p className="lead">
          Historiska spotpriser (day-ahead) per elområde som månadsmedel, från {monthLabel(months[0]!)}. Jämför det aritmetiska medelpriset med
          volymvägda medel – vägda med elområdets totala last respektive med schablonavräkningens förbrukningsprofil (hushåll och
          små företag utan timavräkning).
        </p>
      </header>

      <section className="controls" aria-label="Urval">
        <fieldset>
          <legend>Elområde</legend>
          <div className="chips">
            {ZONE_LIST.map((z) => (
              <button
                key={z}
                type="button"
                className="chip"
                aria-pressed={zones.includes(z)}
                disabled={!zones.includes(z) && !canAddZone}
                title={!zones.includes(z) && !canAddZone ? `Högst ${MAX_SERIES} linjer – välj bort ett mått eller område först` : undefined}
                onClick={() => setZones(toggle(zones, z, ZONE_LIST))}
              >
                <span className="swatch" style={{ background: theme.zone[z] }} />
                {z}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>Mått</legend>
          <div className="chips">
            {MEASURES.map((m) => (
              <button
                key={m.id}
                type="button"
                className="chip"
                aria-pressed={measures.includes(m.id)}
                disabled={!measures.includes(m.id) && !canAddMeasure}
                title={!measures.includes(m.id) && !canAddMeasure ? `Högst ${MAX_SERIES} linjer – välj bort ett område först` : undefined}
                onClick={() => setMeasures(toggle(measures, m.id, MEASURES.map((x) => x.id)))}
              >
                <span className={`linekey ${m.line}`} />
                {m.label}
              </button>
            ))}
          </div>
          {(!canAddZone || !canAddMeasure) && <small className="help">Högst {MAX_SERIES} linjer i diagrammet.</small>}
        </fieldset>
        <fieldset>
          <legend>Konsumentpris</legend>
          <label className="check">
            <input type="checkbox" checked={vat} onChange={(e) => setVat(e.target.checked)} /> Lägg till moms 25 %
          </label>
          <label className="markup">
            Elhandlarens påslag
            <span className="input-unit">
              <input
                type="text"
                inputMode="decimal"
                value={markupText}
                onChange={(e) => setMarkupText(e.target.value)}
                aria-invalid={!markupValid}
                aria-describedby="markup-help"
              />
              öre/kWh
            </span>
          </label>
          <small id="markup-help" className={markupValid ? 'help' : 'help error'}>
            {markupValid ? 'Exkl. moms. Momsen läggs på spotpris + påslag.' : 'Ange ett tal ≥ 0, t.ex. 4,5.'}
          </small>
        </fieldset>
      </section>

      {zones.length > 0 && (
        <section className="keyfigures" aria-label="Senaste hela månaden">
          {zones.map((z) => {
            const r = latestComplete(z);
            if (!r) return null;
            return (
              <div key={z} className="kf">
                <div className="kf-label">
                  <span className="swatch" style={{ background: theme.zone[z] }} /> {z}, {monthLabel(r.month)}
                </div>
                <div className="kf-values">
                  {measures.map((m) => (
                    <div key={m}>
                      <span className="kf-num">{fmt1(consumerPrice(spotOre(r, m), opts))}</span>
                      <span className="kf-unit">{measureInfo(m).short}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </section>
      )}

      <section className="card">
        <div className="card-head">
          <h2>Månadsmedel</h2>
          <span className="unit">{unit}</span>
        </div>
        {zones.length === 0 || measures.length === 0 ? (
          <p className="empty">Välj minst ett elområde och ett mått.</p>
        ) : (
          <PriceChart months={months} byZone={byZone} zones={zones} measures={measures} opts={opts} theme={theme} invoice={invoiceSeries} />
        )}
        <p className="hint">Dra i reglaget under diagrammet för att välja period. Streckad linje = aritmetiskt medel, heldragen = lastvägt, prickad = schablonprofilvägt.{invoiceSeries ? ' Punkter = din faktura.' : ''}</p>
        <div className="actions">
          <button type="button" onClick={() => setShowTable(!showTable)} aria-expanded={showTable}>
            {showTable ? 'Dölj tabell' : 'Visa tabell'}
          </button>
          <button type="button" onClick={csv} disabled={!columns.length}>
            Ladda ned CSV
          </button>
        </div>
        {showTable && columns.length > 0 && (
          <div className="table-wrap">
            <table>
              <caption>
                Månadsmedel, {unit}.{measures.includes('profileWeighted') ? ' Schablonavr.pris = officiellt pris från Mimer/eSett (Nord Pools/eSetts växelkurs).' : ''}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Månad</th>
                  {columns.map((c) => (
                    <th key={c.label} scope="col">
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {tableMonths.map((month) => (
                  <tr key={month}>
                    <th scope="row">
                      {monthLabel(month)}
                      {zones.some((z) => byZone.get(z)?.get(month)?.complete === false) ? ' *' : ''}
                    </th>
                    {columns.map((c) => (
                      <td key={c.label}>{fmt1(cell(c.zone, month, c.measure))}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="note">* Ofullständig månad (pågående eller saknade priser).</p>
          </div>
        )}
      </section>

      <InvoiceComparison state={invoice} onChange={setInvoice} byZone={byZone} markup={markup} onDownload={(rows) => downloadCsv('elpriser-faktura-jamforelse.csv', rows)} />

      <section className="method">
        <h2>Så räknas det</h2>
        <ul>
          {priceData.meta.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
          {anyLowCoverage && (
            <li>
              Lastdata saknas för en del av kvartarna i vissa månader (lägsta täckning i urvalet:{' '}
              {fmtPct(minCoverage)}). Det volymvägda
              medlet bygger då bara på kvartarna med last; täckningen per månad finns i CSV-filen.
            </li>
          )}
        </ul>
        <h2>Källor</h2>
        <ul className="sources">
          {priceData.meta.sources.map((s) => (
            <li key={s.name}>
              <a href={s.url}>{s.name}</a> · <code>{s.api}</code>
            </li>
          ))}
        </ul>
        <p className="fetched">Senast hämtad {new Date(priceData.meta.fetchedAt).toLocaleString('sv-SE', { timeZone: 'Europe/Stockholm' })}.</p>
      </section>
    </div>
  );
}
