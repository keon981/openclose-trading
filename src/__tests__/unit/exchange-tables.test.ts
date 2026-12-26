import { describe, expect, it } from 'vite-plus/test';
import { parseDate, parseNumber } from '../../market/exchange-tables.ts';

describe('parseDate', () => {
  it.each([
    ['115年12月24日', '2026-12-24'],
    ['115/01/12', '2026-01-12'],
    ['1130909', '2024-09-09'],
    ['99/01/14', '2010-01-14'],
    ['2026/07/01', '2026-07-01'],
  ])('reads %s', (text, date) => {
    expect(parseDate(text)).toBe(date);
  });

  it('rejects what is not a date', () => {
    expect(() => parseDate('--')).toThrow('-- is not a date');
  });
});

describe('parseNumber', () => {
  it.each([
    ['1,234.50', 1234.5],
    ['-51,941', -51_941],
    ['0', 0],
    ['----', null],
    ['', null],
  ])('reads %j', (text, value) => {
    expect(parseNumber(text)).toBe(value);
  });
});
