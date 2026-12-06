const nf = new Intl.NumberFormat('sv-SE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 0 });
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

export const fmt1 = (v: number | null | undefined) => (v == null || Number.isNaN(v) ? '–' : nf.format(v));
export const fmt0 = (v: number | null | undefined) => (v == null || Number.isNaN(v) ? '–' : nf0.format(v));
export const fmtPct = (v: number) => `${nf0.format(v * 100)} %`;

/** "2025-11" → "nov 2025" */
export function monthLabel(key: string): string {
  const [y, m] = key.split('-');
  return `${MONTHS[Number(m) - 1]} ${y}`;
}
