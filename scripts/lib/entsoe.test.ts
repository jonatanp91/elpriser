import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NoDataError, apiTime, parsePeriods, toSlots } from './entsoe.ts';
import { aggregateMonth } from './aggregate.ts';
import { fxLookup } from './riksbank.ts';
import { SLOT_MS, monthRange } from '../../src/lib/time.ts';

const fixture = (f: string) => readFileSync(new URL(`../fixtures/${f}`, import.meta.url), 'utf8');

describe('parsePeriods', () => {
  it('läser timpriser och kvartspriser kring övergången 1 okt 2025', () => {
    const periods = parsePeriods(fixture('a44-se3-2025-09-29_10-03.xml'), 'price.amount');
    expect(periods.map((p) => p.resolutionMin)).toEqual([60, 60, 15, 15, 15]);
    expect(new Date(periods[2]!.start).toISOString()).toBe('2025-09-30T22:00:00.000Z');
  });

  it('kastar NoDataError för kvitto med kod 999', () => {
    expect(() => parsePeriods(fixture('ack-999.xml'), 'price.amount')).toThrow(NoDataError);
  });
});

describe('toSlots', () => {
  it('fyller utelämnade positioner med föregående värde (A03) och timmar blir fyra kvartar', () => {
    const [from, to] = monthRange('2015-01');
    const periods = parsePeriods(fixture('a65-se3-2015-01.xml'), 'quantity');
    const slots = toSlots(periods, from, to);
    expect(slots.length).toBe(31 * 24 * 4);
    // Fixturen börjar 2015-01-01T00:00Z, dvs. en timme efter svensk midnatt → första timmen saknas.
    expect(Number.isNaN(slots[0]!)).toBe(true);
    const first = periods[0]!.points[0]![1];
    expect([...slots.slice(4, 8)]).toEqual([first, first, first, first]);
    // Position 178 saknas i fixturen och ska ha position 177:s värde.
    const p177 = periods[0]!.points.find(([pos]) => pos === 177)![1];
    const i178 = 4 + 177 * 4; // position 178 = timme 177 efter fixturens start
    expect(slots[i178]).toBe(p177);
  });

  it('syntetiskt: kvartsupplösning går före timupplösning vid överlapp', () => {
    const from = Date.UTC(2025, 0, 1);
    const slots = toSlots(
      [
        { start: from, end: from + 3600_000, resolutionMin: 60, points: [[1, 10]] },
        { start: from, end: from + 3600_000, resolutionMin: 15, points: [[1, 1], [3, 3]] },
      ],
      from,
      from + 3600_000,
    );
    expect([...slots]).toEqual([1, 1, 3, 3]);
  });
});

describe('aggregateMonth', () => {
  it('aritmetiskt och volymvägt medel, öre/kWh med dagskurs', () => {
    const from = Date.UTC(2025, 0, 1, 12); // mitt på dagen, samma svenska dygn
    const prices = new Float64Array([100, 100, 0, 0]);
    const load = new Float64Array([3000, 3000, 1000, NaN]);
    const agg = aggregateMonth(from, prices, load, () => 11);
    expect(agg.arithmeticEur).toBe(50);
    // (100·750 + 100·750 + 0·250) / 1750
    expect(agg.volumeWeightedEur).toBeCloseTo(85.714, 3);
    expect(agg.arithmeticOre).toBe(55); // 50 · 11 / 10
    expect(agg.loadCoverage).toBe(0.75);
    expect(agg.loadGWh).toBe(1.8);
  });

  it('räknar om med rätt dygns kurs (svensk tid)', () => {
    // 2025-01-01 22:45Z är 23:45 svensk tid den 1:a, 23:00Z är 00:00 den 2:a.
    const from = Date.UTC(2025, 0, 1, 22, 45);
    const rate = fxLookup([
      { date: '2025-01-01', value: 10 },
      { date: '2025-01-02', value: 20 },
    ]);
    const agg = aggregateMonth(from, new Float64Array([10, 10]), new Float64Array([1, 1]), rate);
    expect(agg.arithmeticOre).toBe((10 + 20) / 2);
    expect(from + SLOT_MS).toBe(Date.UTC(2025, 0, 1, 23));
  });
});

describe('tid', () => {
  it('månadsgränser i svensk tid och sommartid', () => {
    const [s, e] = monthRange('2025-03');
    expect(new Date(s).toISOString()).toBe('2025-02-28T23:00:00.000Z');
    expect(new Date(e).toISOString()).toBe('2025-03-31T22:00:00.000Z');
    expect((e - s) / SLOT_MS).toBe(31 * 96 - 4);
    expect(apiTime(s)).toBe('202502282300');
  });
  it('helgdag använder senaste bankdagens kurs', () => {
    const rate = fxLookup([{ date: '2024-12-30', value: 11.5 }]);
    expect(rate('2025-01-01')).toBe(11.5);
    expect(() => rate('2024-12-01')).toThrow();
  });
});
