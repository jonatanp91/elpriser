import { describe, expect, it } from 'vitest';
import { consumerPrice } from './prices.ts';

describe('consumerPrice', () => {
  it('lägger påslaget före momsen', () => {
    expect(consumerPrice(40, { vat: false, markup: 0 })).toBe(40);
    expect(consumerPrice(40, { vat: true, markup: 0 })).toBe(50);
    expect(consumerPrice(40, { vat: true, markup: 4 })).toBe(55);
    expect(consumerPrice(40, { vat: false, markup: 4 })).toBe(44);
    expect(consumerPrice(null, { vat: true, markup: 4 })).toBeNull();
  });
});
