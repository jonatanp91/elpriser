/**
 * Fakturapriser som användaren matar in. Sparas bara i webbläsaren (localStorage), skickas ingenstans.
 */
import type { Zone } from './types.ts';
import { VAT } from './prices.ts';

export interface InvoiceEntry {
  month: string; // YYYY-MM
  price: number; // öre/kWh, som det står på fakturan
}

export interface InvoiceState {
  zone: Zone;
  entries: InvoiceEntry[];
  /** Priserna på fakturan är inklusive moms. */
  includesVat: boolean;
  /** Priserna inkluderar elhandlarens påslag. */
  includesMarkup: boolean;
}

export const EMPTY_INVOICE: InvoiceState = { zone: 'SE3', entries: [], includesVat: false, includesMarkup: true };
const KEY = 'elpriser.faktura.v1';

export function loadInvoice(): InvoiceState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return EMPTY_INVOICE;
    const v = JSON.parse(raw) as InvoiceState;
    if (!Array.isArray(v.entries)) return EMPTY_INVOICE;
    return { ...EMPTY_INVOICE, ...v, entries: v.entries.filter((e) => /^\d{4}-\d\d$/.test(e.month) && Number.isFinite(e.price)) };
  } catch {
    return EMPTY_INVOICE;
  }
}

export function saveInvoice(s: InvoiceState) {
  try {
    if (s.entries.length === 0) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* privat läge e.d. – inget att göra */
  }
}

/** "2025-11  78,5" / "2025-11;78.5" / "nov 2025 78,5" → poster. Rader som inte går att tolka returneras separat. */
const MONTHS: Record<string, string> = { jan: '01', feb: '02', mar: '03', apr: '04', maj: '05', jun: '06', jul: '07', aug: '08', sep: '09', okt: '10', nov: '11', dec: '12' };
export function parseInvoiceText(text: string): { entries: InvoiceEntry[]; rejected: string[] } {
  const entries: InvoiceEntry[] = [];
  const rejected: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let month: string | null = null;
    let rest = '';
    let m = /^(\d{4})-(\d{1,2})\b(.*)$/.exec(line);
    if (m) {
      month = `${m[1]}-${m[2]!.padStart(2, '0')}`;
      rest = m[3]!;
    } else if ((m = /^([a-zåäö]{3})[a-zåäö]*\.?\s+(\d{4})\b(.*)$/i.exec(line)) && MONTHS[m[1]!.toLowerCase()]) {
      month = `${m[2]}-${MONTHS[m[1]!.toLowerCase()]}`;
      rest = m[3]!;
    }
    const num = /(-?\d+(?:[.,]\d+)?)/.exec(rest);
    const mm = month ? Number(month.slice(5)) : 0;
    if (!month || !num || mm < 1 || mm > 12) {
      rejected.push(line);
      continue;
    }
    entries.push({ month, price: Number(num[1]!.replace(',', '.')) });
  }
  return { entries, rejected };
}

/** Fakturapriset exkl. moms och inkl. påslag, öre/kWh. */
export function invoiceExVat(price: number, s: Pick<InvoiceState, 'includesVat' | 'includesMarkup'>, markup: number): number {
  const ex = s.includesVat ? price / (1 + VAT) : price;
  return s.includesMarkup ? ex : ex + markup;
}

/** Slår ihop nya poster med befintliga (samma månad ersätts) och sorterar. */
export function mergeEntries(a: InvoiceEntry[], b: InvoiceEntry[]): InvoiceEntry[] {
  const m = new Map(a.map((e) => [e.month, e]));
  for (const e of b) m.set(e.month, e);
  return [...m.values()].sort((x, y) => x.month.localeCompare(y.month));
}
