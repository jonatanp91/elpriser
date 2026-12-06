/** Kontraktet mellan hämtarskriptet (scripts/fetch-data.ts) och sajten. */
export type Zone = 'SE1' | 'SE2' | 'SE3' | 'SE4';
export const ZONE_LIST: Zone[] = ['SE1', 'SE2', 'SE3', 'SE4'];

export interface MonthRow {
  zone: Zone;
  month: string; // "YYYY-MM", svensk tid
  arithmeticEur: number | null;
  volumeWeightedEur: number | null;
  arithmeticOre: number | null;
  volumeWeightedOre: number | null;
  slots: number;
  priceSlots: number;
  loadCoverage: number;
  loadGWh: number;
  profileWeightedEur: number | null;
  profileWeightedOre: number | null;
  profileCoverage: number;
  profileGWh: number;
  /** Officiellt schablonavräkningspris (Mimer t.o.m. 2023-10, eSett därefter), öre/kWh – Nord Pools/eSetts SEK-kurs. */
  settlementPriceOre: number | null;
  /** Officiellt schablonavräkningspris i EUR/MWh (bara eSett, fr.o.m. 2023-11). */
  settlementPriceEur: number | null;
  minEur: number | null;
  maxEur: number | null;
  /** Månaden är slut och har pris för alla kvartar. */
  complete: boolean;
}

export interface PriceData {
  meta: {
    title: string;
    fetchedAt: string;
    sources: Array<{ name: string; url: string; api: string; license: string }>;
    notes: string[];
  };
  rows: MonthRow[];
}
