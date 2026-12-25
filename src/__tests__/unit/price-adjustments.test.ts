import { describe, expect, it } from 'vite-plus/test';
import { parseNumber, parseRocDate } from '../../market/exchange-tables.ts';
import { readAdjustments } from '../../market/price-adjustments.ts';
import { EXCHANGE_ANSWERS } from '../__mocks__/exchange-answers.ts';

describe('readAdjustments', () => {
  it('reads every kind of change of the TWSE', () => {
    const adjustments = readAdjustments('twse', EXCHANGE_ANSWERS.twseAdjustments);
    expect(adjustments.map(({ date, reason, symbol }) => [symbol, date, reason])).toEqual([
      ['2881', '2026-07-01', '除權息'],
      ['1414', '2026-01-12', '減資'],
      ['4763', '2025-06-30', '變更面額'],
      ['0050', '2025-06-18', 'ETF 分割'],
    ]);
    expect(adjustments[0].factor).toBeCloseTo(125.25 / 129.5, 10);
    expect(adjustments[1].factor).toBeGreaterThan(1);
    expect(adjustments[3].factor).toBeCloseTo(0.25, 3);
  });

  it('reads every kind of change of the TPEx', () => {
    const adjustments = readAdjustments('tpex', EXCHANGE_ANSWERS.tpexAdjustments);
    expect(new Set(adjustments.map(({ reason }) => reason))).toEqual(
      new Set(['除權息', '減資', '變更面額']),
    );
    expect(adjustments.find(({ reason }) => reason === '變更面額')).toEqual({
      date: '2024-09-09',
      factor: 0.1,
      reason: '變更面額',
      symbol: '6763',
    });
  });

  it('is empty for a month in which nothing changed', () => {
    const nothing = { stat: '很抱歉，沒有符合條件的資料!' };
    expect(readAdjustments('twse', [nothing, nothing, nothing, nothing])).toEqual([]);
  });
});

describe('parseRocDate', () => {
  it.each([
    ['115年12月24日', '2026-12-24'],
    ['115/01/12', '2026-01-12'],
    ['1130909', '2024-09-09'],
    ['99/01/14', '2010-01-14'],
  ])('reads %s', (text, date) => {
    expect(parseRocDate(text)).toBe(date);
  });

  it('rejects what is not a date', () => {
    expect(() => parseRocDate('--')).toThrow('-- is not a date');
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
