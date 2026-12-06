import { useState } from 'react';
import type { MonthRow, Zone } from '../lib/types.ts';
import { ZONE_LIST } from '../lib/types.ts';
import { type InvoiceEntry, type InvoiceState, invoiceExVat, mergeEntries, parseInvoiceText } from '../lib/invoice.ts';
import { fmt1, monthLabel } from '../lib/format.ts';

interface Props {
  state: InvoiceState;
  onChange: (s: InvoiceState) => void;
  byZone: Map<Zone, Map<string, MonthRow>>;
  markup: number;
  onDownload: (rows: string[][]) => void;
}

const parsePrice = (s: string) => Number(s.replace(',', '.').trim());

export default function InvoiceComparison({ state, onChange, byZone, markup, onDownload }: Props) {
  const [month, setMonth] = useState('');
  const [price, setPrice] = useState('');
  const [paste, setPaste] = useState('');
  const [pasteMsg, setPasteMsg] = useState<string | null>(null);
  const priceOk = price.trim() !== '' && Number.isFinite(parsePrice(price));

  const set = (patch: Partial<InvoiceState>) => onChange({ ...state, ...patch });
  const add = (e: InvoiceEntry[]) => set({ entries: mergeEntries(state.entries, e) });

  const rows = state.entries.map((e) => {
    const r = byZone.get(state.zone)?.get(e.month);
    const inv = invoiceExVat(e.price, state, markup);
    const spot = r?.profileWeightedOre ?? null;
    const diff = spot == null ? null : inv - spot;
    return { e, r, inv, spot, diff, other: diff == null ? null : diff - markup };
  });
  const withDiff = rows.filter((x) => x.diff != null);
  const avg = (f: (x: (typeof rows)[number]) => number) => (withDiff.length ? withDiff.reduce((s, x) => s + f(x), 0) / withDiff.length : null);

  return (
    <section className="card invoice" aria-labelledby="invoice-h">
      <div className="card-head">
        <h2 id="invoice-h">Jämför med din faktura</h2>
        <span className="unit">sparas bara i din webbläsare</span>
      </div>
      <p className="hint">
        Ange det rörliga elpriset per kWh från fakturan (elhandelns energipris – inte elnät eller energiskatt). Det jämförs med det
        schablonprofilvägda spotpriset, som är vad schablonavräknade kunders förbrukning kostade på elbörsen. Skillnaden är vad
        elhandlaren tar ut utöver det: påslag, elcertifikat, avgifter, balanskostnad och eventuell avvikelse i deras egen kundprofil.
        Är din anläggning timavräknad gäller i stället din egen förbrukning, och jämförelsen blir ungefärlig.
      </p>

      <div className="invoice-settings">
        <label>
          Elområde{' '}
          <select value={state.zone} onChange={(e) => set({ zone: e.target.value as Zone })}>
            {ZONE_LIST.map((z) => (
              <option key={z}>{z}</option>
            ))}
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={state.includesVat} onChange={(e) => set({ includesVat: e.target.checked })} /> Priserna är inkl. moms
        </label>
        <label className="check">
          <input type="checkbox" checked={state.includesMarkup} onChange={(e) => set({ includesMarkup: e.target.checked })} /> Priserna inkluderar
          påslaget
        </label>
      </div>
      {!state.includesMarkup && markup === 0 && (
        <p className="help error">Ange påslaget i fältet "Elhandlarens påslag" ovan, så läggs det till fakturapriset.</p>
      )}

      <form
        className="invoice-add"
        onSubmit={(ev) => {
          ev.preventDefault();
          if (!month || !priceOk) return;
          add([{ month, price: parsePrice(price) }]);
          setPrice('');
        }}
      >
        <label>
          Månad <input type="month" value={month} min="2015-01" onChange={(e) => setMonth(e.target.value)} required />
        </label>
        <label>
          Pris{' '}
          <span className="input-unit">
            <input type="text" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} aria-invalid={price !== '' && !priceOk} required />
            öre/kWh
          </span>
        </label>
        <button type="submit" disabled={!month || !priceOk}>
          Lägg till
        </button>
      </form>

      <details className="paste">
        <summary>Klistra in flera månader</summary>
        <textarea
          rows={5}
          value={paste}
          onChange={(e) => setPaste(e.target.value)}
          placeholder={'2025-10 62,4\n2025-11 78,5\nnov 2024 55,1'}
          aria-label="En månad per rad: månad och pris i öre/kWh"
        />
        <button
          type="button"
          onClick={() => {
            const { entries, rejected } = parseInvoiceText(paste);
            if (entries.length) add(entries);
            setPasteMsg(`${entries.length} månader tillagda${rejected.length ? `. Kunde inte läsa: ${rejected.join(' | ')}` : '.'}`);
            if (!rejected.length) setPaste('');
          }}
        >
          Lägg till från texten
        </button>
        {pasteMsg && <p className="help">{pasteMsg}</p>}
      </details>

      {rows.length > 0 && (
        <div className="table-wrap">
          <table>
            <caption>
              {state.zone}, öre/kWh exkl. moms. Skillnad = faktura − schablonprofilvägt spotpris.
              {markup ? ` Övrigt = skillnad − påslag (${fmt1(markup)} öre).` : ''}
            </caption>
            <thead>
              <tr>
                <th scope="col">Månad</th>
                <th scope="col">Faktura</th>
                <th scope="col">Schablonprofilvägt spot</th>
                <th scope="col">Skillnad</th>
                {markup ? <th scope="col">Övrigt</th> : null}
                <th scope="col">
                  <span className="sr-only">Ta bort</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ e, r, inv, spot, diff, other }) => (
                <tr key={e.month}>
                  <th scope="row">
                    {monthLabel(e.month)}
                    {r && !r.complete ? ' *' : ''}
                  </th>
                  <td>{fmt1(inv)}</td>
                  <td>{spot == null ? 'saknas' : fmt1(spot)}</td>
                  <td>{fmt1(diff)}</td>
                  {markup ? <td>{fmt1(other)}</td> : null}
                  <td>
                    <button type="button" className="link" onClick={() => set({ entries: state.entries.filter((x) => x.month !== e.month) })} aria-label={`Ta bort ${monthLabel(e.month)}`}>
                      Ta bort
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
            {withDiff.length > 1 && (
              <tfoot>
                <tr>
                  <th scope="row">Snitt ({withDiff.length} mån)</th>
                  <td>{fmt1(avg((x) => x.inv))}</td>
                  <td>{fmt1(avg((x) => x.spot!))}</td>
                  <td>{fmt1(avg((x) => x.diff!))}</td>
                  {markup ? <td>{fmt1(avg((x) => x.other!))}</td> : null}
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
          <p className="note">
            Snittet är ett enkelt medel av månaderna (inte vägt med din förbrukning).
            {rows.some((x) => x.r && !x.r.complete) ? ' * Ofullständig månad.' : ''}
          </p>
          <div className="actions">
            <button
              type="button"
              onClick={() =>
                onDownload([
                  ['Månad', 'Elområde', 'Faktura exkl. moms (öre/kWh)', 'Schablonprofilvägt spot (öre/kWh)', 'Skillnad', 'Påslag', 'Övrigt'],
                  ...rows.map((x) =>
                    [x.e.month, state.zone, x.inv, x.spot, x.diff, markup, x.other].map((v) => (typeof v === 'number' ? v.toFixed(2).replace('.', ',') : (v ?? ''))),
                  ),
                ])
              }
            >
              Ladda ned jämförelsen (CSV)
            </button>
            <button type="button" onClick={() => set({ entries: [] })}>
              Rensa alla
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
