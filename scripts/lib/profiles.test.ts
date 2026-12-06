import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { energyToSlots, mimerTime, parseEsettProfile, parseMimerPrices, parseMimerProfile } from './profiles.ts';
import { aggregateMonth } from './aggregate.ts';
import { monthRange } from '../../src/lib/time.ts';

const fixture = (f: string) => readFileSync(new URL(`../fixtures/${f}`, import.meta.url), 'utf8');

describe('Mimer', () => {
  it('tider är svensk normaltid (UTC+1) året runt', () => {
    expect(new Date(mimerTime('2015-01-01 00:00')).toISOString()).toBe('2014-12-31T23:00:00.000Z');
    expect(new Date(mimerTime('2015-07-01 00:00')).toISOString()).toBe('2015-06-30T23:00:00.000Z');
  });

  it('läser profil (kWh, negativt) som positiv MWh per timme', () => {
    const r = parseMimerProfile(fixture('mimer-profil-se3-2015-01-01.csv'));
    expect(r).toHaveLength(3);
    expect(r[0]).toEqual({ start: Date.UTC(2014, 11, 31, 23), minutes: 60, mwh: 4434.318015 });
  });

  it('läser schablonavräkningspris (medelpris SEK/MWh)', () => {
    const p = parseMimerPrices(fixture('mimer-schablonpris-se3-2015.csv'));
    expect(p.get('2015-01')).toBe(289.54);
    expect(p.size).toBe(3);
  });
});

describe('eSett EXP18', () => {
  it('kvartar, negativt tecken → positiv energi', () => {
    const r = parseEsettProfile(JSON.parse(fixture('esett-exp18-se3-2023-11-01.json')));
    expect(r[0]).toEqual({ start: Date.parse('2023-10-31T23:00:00Z'), minutes: 15, mwh: 645.769639 });
  });
});

describe('energyToSlots och profilvägning', () => {
  it('en timme delas på fyra kvartar och vägningen följer profilen', () => {
    const [from] = monthRange('2015-01');
    const slots = energyToSlots(parseMimerProfile(fixture('mimer-profil-se3-2015-01-01.csv')), from, from + 3 * 3600_000);
    expect(slots[0]).toBeCloseTo(4434.318015 / 4, 6);
    expect(slots.every((v) => !Number.isNaN(v))).toBe(true);
    const prices = new Float64Array(12).fill(10);
    prices.fill(40, 8); // dyr tredje timme
    const agg = aggregateMonth(from, prices, new Float64Array(12).fill(NaN), () => 10, slots);
    const e = [4434.318015, 4259.342598, 4109.289324];
    expect(agg.profileWeightedEur).toBeCloseTo((10 * e[0]! + 10 * e[1]! + 40 * e[2]!) / (e[0]! + e[1]! + e[2]!), 3);
    expect(agg.profileCoverage).toBe(1);
  });
});
