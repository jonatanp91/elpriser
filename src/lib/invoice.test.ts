import { describe, expect, it } from 'vitest';
import { invoiceExVat, mergeEntries, parseInvoiceText } from './invoice.ts';

describe('parseInvoiceText', () => {
  it('tolkar olika format och rapporterar rader som inte går att läsa', () => {
    const { entries, rejected } = parseInvoiceText('2025-11 78,5\n2025-1;60.25\nnov 2024  55\nokt. 2024 kr 49,9\nhej\n2025-13 4');
    expect(entries).toEqual([
      { month: '2025-11', price: 78.5 },
      { month: '2025-01', price: 60.25 },
      { month: '2024-11', price: 55 },
      { month: '2024-10', price: 49.9 },
    ]);
    expect(rejected).toEqual(['hej', '2025-13 4']);
  });
});

describe('invoiceExVat', () => {
  it('drar moms och lägger till påslag vid behov', () => {
    expect(invoiceExVat(100, { includesVat: true, includesMarkup: true }, 5)).toBe(80);
    expect(invoiceExVat(80, { includesVat: false, includesMarkup: false }, 5)).toBe(85);
  });
});

describe('mergeEntries', () => {
  it('ersätter samma månad och sorterar', () => {
    expect(mergeEntries([{ month: '2025-02', price: 1 }, { month: '2025-01', price: 2 }], [{ month: '2025-02', price: 3 }])).toEqual([
      { month: '2025-01', price: 2 },
      { month: '2025-02', price: 3 },
    ]);
  });
});
