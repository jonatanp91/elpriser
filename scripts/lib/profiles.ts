/**
 * Schablonavräkningens förbrukningsprofil per elområde och de officiella schablonavräkningspriserna.
 *
 * - t.o.m. 2023-10-31: Svenska kraftnäts Mimer (mimer.svk.se). Profil per timme i kWh, priser per månad i SEK/MWh.
 *   Mimers tider är svensk normaltid (UTC+1) året runt och avser timmens början – fastställt genom att korrelera
 *   profilen mot ENTSO-E:s last (UTC) vid olika förskjutningar, januari och juni 2015 (bäst vid +1 h båda gångerna).
 * - fr.o.m. 2023-11-01: eSett Open Data. Profil per kvart i MWh (EXP18), priser per månad i EUR och SEK (EXP17).
 *   EXP17/EXP18 finns inte i eSetts OpenAPI-beskrivning; sökvägarna kommer från eSetts webbplats (opendata.esett.com).
 *
 * Förbrukning anges med negativt tecken i båda källorna; här lagras uttaget som positiv energi.
 */
import { SLOT_MS } from '../../src/lib/time.ts';
import { ZONES, type Zone } from './entsoe.ts';

export const MIMER = 'https://mimer.svk.se';
export const ESETT = 'https://api.opendata.esett.com';
/** Första månaden som eSett publicerar profiler och priser för. */
export const ESETT_FROM_MONTH = '2023-11';

const ZONE_NUM: Record<Zone, number> = { SE1: 1, SE2: 2, SE3: 3, SE4: 4 };

export interface EnergyRecord {
  start: number; // UTC-ms
  minutes: number; // 60 eller 15
  mwh: number; // positiv
}

async function get(url: string, attempts = 4): Promise<string> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
      if (res.ok) return await res.text();
      lastErr = new Error(`HTTP ${res.status} för ${url}`);
    } catch (e) {
      lastErr = e;
    }
    await new Promise((r) => setTimeout(r, 2000 * 2 ** i));
  }
  throw lastErr;
}

/** Svenskt decimaltal ("-4434318,015") → number. */
const svNum = (s: string) => Number(s.replace(/\s/g, '').replace(',', '.'));

/** "2015-01-01 00:00" i Mimer-tid (UTC+1) → UTC-ms. */
export function mimerTime(s: string): number {
  const m = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)$/.exec(s);
  if (!m) throw new Error(`Okänd Mimer-tid: ${s}`);
  return Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!) - 3600_000;
}

/** Tolkar Mimers profil-CSV (Period;Värde (kWh);Publiceringstidpunkt). */
export function parseMimerProfile(csv: string): EnergyRecord[] {
  const out: EnergyRecord[] = [];
  for (const line of csv.replace(/^﻿/, '').split(/\r?\n/)) {
    const [period, value] = line.split(';');
    if (!period || !/^\d{4}-/.test(period) || value === undefined || value === '') continue;
    out.push({ start: mimerTime(period), minutes: 60, mwh: -svNum(value) / 1000 });
  }
  return out;
}

/** Tolkar Mimers pris-CSV → månad ("YYYY-MM") → medelpris SEK/MWh. Månader med 0 (ej beräknade) hoppas över. */
export function parseMimerPrices(csv: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const line of csv.replace(/^﻿/, '').split(/\r?\n/)) {
    const cols = line.split(';');
    if (!/^\d{4}-\d\d-01/.test(cols[0] ?? '')) continue;
    const v = svNum(cols[3] ?? '');
    if (Number.isFinite(v) && v !== 0) out.set(cols[0]!.slice(0, 7), v);
  }
  return out;
}

interface EsettProfileRow {
  timestampUTC: string;
  quantity: number;
}

/** Tolkar eSett EXP18 (kvartar eller timmar – upplösningen avgörs av avståndet mellan raderna). */
export function parseEsettProfile(rows: EsettProfileRow[]): EnergyRecord[] {
  const times = rows.map((r) => Date.parse(r.timestampUTC));
  let step = Infinity;
  for (let i = 1; i < times.length; i++) step = Math.min(step, times[i]! - times[i - 1]!);
  const minutes = Number.isFinite(step) ? Math.round(step / 60_000) : 15;
  if (minutes !== 15 && minutes !== 60) throw new Error(`eSett-profil med oväntad upplösning ${minutes} min`);
  return rows.map((r, i) => ({ start: times[i]!, minutes, mwh: -r.quantity }));
}

/** Lägger energi på kvartsrutnätet [from, to); en timme delas lika på fyra kvartar. Saknade kvartar = NaN. */
export function energyToSlots(records: EnergyRecord[], from: number, to: number): Float64Array {
  const n = Math.round((to - from) / SLOT_MS);
  const slots = new Float64Array(n).fill(NaN);
  for (const r of records) {
    const parts = r.minutes / 15;
    for (let q = 0; q < parts; q++) {
      const i = Math.round((r.start + q * SLOT_MS - from) / SLOT_MS);
      if (i >= 0 && i < n) slots[i] = r.mwh / parts;
    }
  }
  return slots;
}

const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Mimer-profil för elområdet; periodTo är inklusive dygn. Hämtar ett dygn extra i båda ändar (tidszon). */
export async function fetchMimerProfile(zone: Zone, from: number, to: number): Promise<EnergyRecord[]> {
  const url = `${MIMER}/ConsumptionProfile/DownloadText?groupByType=0&periodFrom=${isoDate(from - 86400_000)}&periodTo=${isoDate(to)}&networkAreaIdString=SN${ZONE_NUM[zone]}`;
  return parseMimerProfile(await get(url));
}

export async function fetchMimerPrices(zone: Zone, fromMonth: string, toMonth: string): Promise<Map<string, number>> {
  const n = ZONE_NUM[zone];
  const url = `${MIMER}/ProfileSettlementPrice/DownloadText?groupByType=1&periodMonthFrom=${fromMonth}&periodMonthTo=${toMonth}&constraintAreaId=${n}&networkAreaId=SN${n}`;
  return parseMimerPrices(await get(url));
}

const isoUtc = (ms: number) => new Date(ms).toISOString();

export async function fetchEsettProfile(zone: Zone, from: number, to: number): Promise<EnergyRecord[]> {
  const url = `${ESETT}/EXP18/LoadProfile?start=${isoUtc(from)}&end=${isoUtc(to)}&mba=${ZONES[zone]}`;
  const text = await get(url);
  return text.trim() ? parseEsettProfile(JSON.parse(text) as EsettProfileRow[]) : [];
}

export interface EsettPrice {
  priceEur: number;
  priceSek: number;
}

/** eSett EXP17 → månad → pris. `timestamp` är månadens början i svensk normaltid ("2025-07-01T00:00:00"). */
export async function fetchEsettPrices(zone: Zone, from: number, to: number): Promise<Map<string, EsettPrice>> {
  const url = `${ESETT}/EXP17/ReconciliationPrices?start=${isoUtc(from)}&end=${isoUtc(to)}&mba=${ZONES[zone]}&resolution=Month`;
  const text = await get(url);
  const rows = text.trim() ? (JSON.parse(text) as Array<{ timestamp: string; priceEur: number; priceSek: number }>) : [];
  return new Map(rows.map((r) => [r.timestamp.slice(0, 7), { priceEur: r.priceEur, priceSek: r.priceSek }]));
}
