import type { MonthRow, Zone } from './types.ts';

export const VAT = 0.25;
/** Max antal serier i diagrammet (visualiseringsregel). */
export const MAX_SERIES = 8;

export interface PriceOptions {
  vat: boolean;
  /** Elhandlarens påslag, öre/kWh exkl. moms. */
  markup: number;
}

export type Measure = 'arithmetic' | 'volumeWeighted' | 'profileWeighted';
export const MEASURES: Array<{ id: Measure; label: string; short: string; code: string; line: 'dashed' | 'solid' | 'dotted' }> = [
  { id: 'arithmetic', label: 'Aritmetiskt medel', short: 'aritm.', code: 'a', line: 'dashed' },
  { id: 'volumeWeighted', label: 'Lastvägt medel', short: 'lastv.', code: 'v', line: 'solid' },
  { id: 'profileWeighted', label: 'Schablonprofilvägt medel', short: 'schablonv.', code: 's', line: 'dotted' },
];
export const measureInfo = (m: Measure) => MEASURES.find((x) => x.id === m)!;

/** Pris till konsument: (spotpris + påslag) × (1 + moms). Spotpriset i öre/kWh exkl. moms. */
export function consumerPrice(spotOre: number | null, opts: PriceOptions): number | null {
  if (spotOre == null) return null;
  return (spotOre + opts.markup) * (opts.vat ? 1 + VAT : 1);
}

export function spotOre(row: MonthRow, m: Measure): number | null {
  if (m === 'arithmetic') return row.arithmeticOre;
  if (m === 'volumeWeighted') return row.volumeWeightedOre;
  return row.profileWeightedOre;
}

/** Index zone → month → row. */
export function indexRows(rows: MonthRow[]) {
  const byZone = new Map<Zone, Map<string, MonthRow>>();
  const months = new Set<string>();
  for (const r of rows) {
    if (!byZone.has(r.zone)) byZone.set(r.zone, new Map());
    byZone.get(r.zone)!.set(r.month, r);
    months.add(r.month);
  }
  return { byZone, months: [...months].sort() };
}
