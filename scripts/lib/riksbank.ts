/**
 * Riksbankens SWEA-API: dagliga växelkurser. Serien SEKEURPMI = antal SEK per 1 EUR (mittkurs).
 * Kurser finns bara för bankdagar; för helger och helgdagar används närmast föregående bankdags kurs.
 */
export const FX_SERIES = 'SEKEURPMI';
export const fxUrl = (from: string, to: string) => `https://api.riksbank.se/swea/v1/Observations/${FX_SERIES}/${from}/${to}`;

export interface FxObservation {
  date: string; // YYYY-MM-DD
  value: number; // SEK per EUR
}

export async function fetchFx(from: string, to: string): Promise<FxObservation[]> {
  let lastErr: unknown;
  for (let i = 0; i < 4; i++) {
    try {
      const res = await fetch(fxUrl(from, to), { signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`Riksbanken HTTP ${res.status}`);
      const data = (await res.json()) as FxObservation[];
      if (!Array.isArray(data) || data.length === 0) throw new Error('Riksbanken: tomt svar');
      for (const o of data) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(o.date) || !(o.value > 5 && o.value < 20)) {
          throw new Error(`Riksbanken: orimlig observation ${JSON.stringify(o)}`);
        }
      }
      return data.sort((a, b) => a.date.localeCompare(b.date));
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 3000 * 2 ** i));
    }
  }
  throw lastErr;
}

/** Returnerar en funktion datum → kurs (senaste kurs på eller före datumet). */
export function fxLookup(obs: FxObservation[]): (date: string) => number {
  const dates = obs.map((o) => o.date);
  return (date: string) => {
    let lo = 0;
    let hi = dates.length - 1;
    let found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (dates[mid]! <= date) {
        found = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    if (found < 0) throw new Error(`Ingen växelkurs på eller före ${date}`);
    return obs[found]!.value;
  };
}
