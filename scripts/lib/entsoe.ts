/**
 * ENTSO-E Transparency Platform (RESTful API) – hämtning och tolkning av XML-svar.
 *
 * - Day-ahead-priser: documentType=A44, in_Domain = out_Domain = elområdet. EUR/MWh.
 * - Faktisk total last: documentType=A65, processType=A16, outBiddingZone_Domain = elområdet. MW.
 *
 * Tidsserierna har curveType A03 ("variable sized block"): en punkt gäller fram till nästa punkts
 * position, dvs. utelämnade positioner har samma värde som närmast föregående. Allt läggs ut på ett
 * gemensamt rutnät med kvartar (15 min), så att timpriser (före 1 okt 2025) och kvartspriser (därefter),
 * liksom last med timupplösning och kvartsupplösning, kan räknas på samma sätt.
 */
import { XMLParser } from 'fast-xml-parser';
import { SLOT_MS } from '../../src/lib/time.ts';

export const API = 'https://web-api.tp.entsoe.eu/api';

/** EIC-koder för de svenska elområdena. */
export const ZONES = {
  SE1: '10Y1001A1001A44P',
  SE2: '10Y1001A1001A45N',
  SE3: '10Y1001A1001A46L',
  SE4: '10Y1001A1001A47J',
} as const;
export type Zone = keyof typeof ZONES;

export interface Period {
  start: number; // UTC-ms
  end: number;
  resolutionMin: number;
  /** position (1-baserad) → värde */
  points: Array<[number, number]>;
}

const parser = new XMLParser({
  ignoreAttributes: true,
  removeNSPrefix: true,
  parseTagValue: false,
  isArray: (name) => ['TimeSeries', 'Period', 'Point', 'Reason'].includes(name),
});

function parseResolution(r: string): number {
  const m = /^PT(\d+)M$/.exec(r);
  if (!m) throw new Error(`Okänd upplösning: ${r}`);
  return Number(m[1]);
}

/** ENTSO-E skriver tider som "2025-10-31T23:00Z" – Date.parse klarar det. */
function parseTime(s: string): number {
  const t = Date.parse(s);
  if (Number.isNaN(t)) throw new Error(`Ogiltig tid: ${s}`);
  return t;
}

export class NoDataError extends Error {}

/**
 * Tolkar ett ENTSO-E-svar. `valueTag` är 'price.amount' (A44) eller 'quantity' (A65).
 * Kastar NoDataError om svaret är ett kvitto med "No matching data found" (kod 999).
 */
export function parsePeriods(xml: string, valueTag: 'price.amount' | 'quantity'): Period[] {
  const doc = parser.parse(xml) as Record<string, any>;
  if (doc.Acknowledgement_MarketDocument) {
    const reasons: any[] = doc.Acknowledgement_MarketDocument.Reason ?? [];
    const text = reasons.map((r) => `${r.code}: ${r.text}`).join('; ');
    if (reasons.some((r) => String(r.code) === '999')) throw new NoDataError(text);
    throw new Error(`ENTSO-E svarade med kvitto: ${text}`);
  }
  const root = doc.Publication_MarketDocument ?? doc.GL_MarketDocument;
  if (!root) throw new Error(`Okänt dokument: ${Object.keys(doc).join(', ')}`);
  const out: Period[] = [];
  for (const ts of root.TimeSeries ?? []) {
    const curve = String(ts.curveType ?? 'A01');
    if (curve !== 'A01' && curve !== 'A03') throw new Error(`Okänd curveType ${curve}`);
    for (const p of ts.Period ?? []) {
      const points: Array<[number, number]> = (p.Point ?? []).map((pt: any) => {
        const v = Number(pt[valueTag]);
        const pos = Number(pt.position);
        if (!Number.isFinite(v) || !Number.isInteger(pos)) throw new Error(`Ogiltig punkt: ${JSON.stringify(pt)}`);
        return [pos, v] as [number, number];
      });
      points.sort((a, b) => a[0] - b[0]);
      out.push({
        start: parseTime(p.timeInterval.start),
        end: parseTime(p.timeInterval.end),
        resolutionMin: parseResolution(String(p.resolution)),
        points,
      });
    }
  }
  return out;
}

/**
 * Lägger ut perioderna på ett kvartsrutnät [from, to). Kvartar utan värde blir NaN.
 * Utelämnade positioner fylls med föregående värde (A03). Överlappar två perioder vinner den
 * finaste upplösningen (så att t.ex. kvartspriser går före timpriser för samma tid).
 */
export function toSlots(periods: Period[], from: number, to: number): Float64Array {
  const n = Math.round((to - from) / SLOT_MS);
  const values = new Float64Array(n).fill(NaN);
  const res = new Float64Array(n).fill(Infinity);
  for (const p of periods) {
    if (p.resolutionMin % 15 !== 0) throw new Error(`Upplösning ${p.resolutionMin} min går inte att lägga på kvartar`);
    const perPos = p.resolutionMin / 15;
    const positions = Math.round((p.end - p.start) / (p.resolutionMin * 60_000));
    let k = 0;
    let current = NaN;
    for (let pos = 1; pos <= positions; pos++) {
      while (k < p.points.length && p.points[k]![0] <= pos) current = p.points[k++]![1];
      if (Number.isNaN(current)) continue; // ingen punkt ännu i perioden
      const t0 = p.start + (pos - 1) * p.resolutionMin * 60_000;
      for (let q = 0; q < perPos; q++) {
        const i = Math.round((t0 + q * SLOT_MS - from) / SLOT_MS);
        if (i < 0 || i >= n) continue;
        if (p.resolutionMin < res[i]!) {
          values[i] = current;
          res[i] = p.resolutionMin;
        }
      }
    }
  }
  return values;
}

/** "yyyyMMddHHmm" i UTC, som API:et vill ha. */
export function apiTime(ms: number): string {
  return new Date(ms).toISOString().slice(0, 16).replace(/[-T:]/g, '');
}

export function priceUrl(zone: Zone, from: number, to: number): string {
  const z = ZONES[zone];
  return `${API}?documentType=A44&in_Domain=${z}&out_Domain=${z}&periodStart=${apiTime(from)}&periodEnd=${apiTime(to)}`;
}

export function loadUrl(zone: Zone, from: number, to: number): string {
  return `${API}?documentType=A65&processType=A16&outBiddingZone_Domain=${ZONES[zone]}&periodStart=${apiTime(from)}&periodEnd=${apiTime(to)}`;
}


const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Hämtar ett ENTSO-E-dokument. Token skickas i headern SECURITY_TOKEN (aldrig i URL:en, så att den inte
 * hamnar i loggar). Token läses från miljövariabeln ENTSOE_TOKEN.
 */
export async function fetchEntsoe(url: string, attempts = 4): Promise<string> {
  const token = process.env.ENTSOE_TOKEN;
  if (!token) throw new Error('Miljövariabeln ENTSOE_TOKEN saknas (din säkerhetstoken från ENTSO-E).');
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { headers: { SECURITY_TOKEN: token }, signal: AbortSignal.timeout(60_000) });
      const body = await res.text();
      // "Inga data" kommer som HTTP 200 eller 400 med ett kvittodokument – låt parsePeriods avgöra.
      if (res.ok || (res.status === 400 && body.includes('Acknowledgement_MarketDocument'))) return body;
      if (res.status === 401 || res.status === 403) throw Object.assign(new Error(`ENTSO-E nekade (HTTP ${res.status}) – kontrollera token`), { fatal: true });
      lastErr = new Error(`HTTP ${res.status}: ${body.slice(0, 200)}`);
    } catch (e) {
      if ((e as { fatal?: boolean }).fatal) throw e;
      lastErr = e;
    }
    await sleep(2000 * 2 ** i);
  }
  throw lastErr;
}
