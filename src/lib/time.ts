/**
 * Tidshantering. All tid lagras som UTC-millisekunder; månader och dygn räknas i svensk tid
 * (Europe/Stockholm), eftersom elpriset sätts per svenskt leveransdygn.
 */
export const TZ = 'Europe/Stockholm';
export const SLOT_MS = 15 * 60 * 1000;

const partsFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function localParts(ms: number) {
  const p: Record<string, string> = {};
  for (const { type, value } of partsFmt.formatToParts(new Date(ms))) p[type] = value;
  return p as { year: string; month: string; day: string; hour: string; minute: string };
}

/** Svensk tids avvikelse från UTC i minuter vid tidpunkten (60 eller 120). */
export function offsetMinutes(ms: number): number {
  const p = localParts(ms);
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return Math.round((asUtc - Math.floor(ms / 60000) * 60000) / 60000);
}

/** UTC-ms för midnatt svensk tid den 1:a i månaden (month 1–12). Sommartidsbyten sker aldrig vid midnatt. */
export function monthStartUtc(year: number, month: number): number {
  const naive = Date.UTC(year, month - 1, 1);
  return naive - offsetMinutes(naive - 2 * 3600_000) * 60_000;
}

/** Månadsnyckel "YYYY-MM" → [start, slut) i UTC-ms. */
export function monthRange(key: string): [number, number] {
  const [y, m] = key.split('-').map(Number) as [number, number];
  const start = monthStartUtc(y, m);
  const end = m === 12 ? monthStartUtc(y + 1, 1) : monthStartUtc(y, m + 1);
  return [start, end];
}

/** "YYYY-MM-DD" i svensk tid. */
export function localDate(ms: number): string {
  const p = localParts(ms);
  return `${p.year}-${p.month}-${p.day}`;
}

/** "YYYY-MM" i svensk tid. */
export function localMonth(ms: number): string {
  return localDate(ms).slice(0, 7);
}

/** Alla månadsnycklar från och med `from` till och med `to`. */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split('-').map(Number) as [number, number];
  const [ty, tm] = to.split('-').map(Number) as [number, number];
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}
