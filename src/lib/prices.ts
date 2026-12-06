import type { MonthRow, Zone } from './types.ts';

export const VAT = 0.25;

export interface PriceOptions {
  vat: boolean;
  /** Elhandlarens påslag, öre/kWh exkl. moms. */
  markup: number;
}

export type Measure = 'arithmetic' | 'volumeWeighted';
export const MEASURES: Array<{ id: Measure; label: string }> = [
  { id: 'arithmetic', label: 'Aritmetiskt medel' },
  { id: 'volumeWeighted', label: 'Volymvägt medel' },
];

/** Pris till konsument: (spotpris + påslag) × (1 + moms). Spotpriset i öre/kWh exkl. moms. */
export function consumerPrice(spotOre: number | null, opts: PriceOptions): number | null {
  if (spotOre == null) return null;
  return (spotOre + opts.markup) * (opts.vat ? 1 + VAT : 1);
}

export function spotOre(row: MonthRow, m: Measure): number | null {
  return m === 'arithmetic' ? row.arithmeticOre : row.volumeWeightedOre;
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
