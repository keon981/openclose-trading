import { describe, expect, test } from 'vite-plus/test';
import {
  readHolderDistributions,
  readRevenues,
  readValuations,
} from '../../market/fundamentals.ts';
import { MARKET_LISTS } from '../__mocks__/market-lists.ts';

describe('readValuations', () => {
  test('reads the ratios of listed stocks, with none for a loss', () => {
    expect(readValuations('twse', MARKET_LISTS.valuationsTwse, '2026-12-24')).toEqual([
      { dividendYield: 3.3, pbRatio: 0.78, peRatio: 69.29, symbol: '1101' },
      { dividendYield: 0, pbRatio: 0.59, peRatio: null, symbol: '1213' },
      expect.objectContaining({ symbol: '2330' }),
    ]);
  });

  test('reads the over-the-counter report, whose columns come in another order', () => {
    const [first, second] = readValuations('tpex', MARKET_LISTS.valuationsTpex, '2026-12-24');
    expect(first).toEqual({ dividendYield: 0.96, pbRatio: 1.6, peRatio: 11.33, symbol: '1240' });
    expect(second.peRatio).toBeNull();
  });

  test('refuses a report of another day', () => {
    expect(() => readValuations('twse', MARKET_LISTS.valuationsTwse, '2026-12-23')).toThrow(
      'Asked for 2026-12-23',
    );
  });
});

describe('readRevenues', () => {
  test('reads the month and the changes', () => {
    const [first] = readRevenues(MARKET_LISTS.revenues);
    expect(first).toMatchObject({
      industry: '水泥工業',
      month: '2026-11-01',
      revenue: 13955298,
      symbol: '1101',
    });
    expect(first.changeYear).toBeCloseTo(6.35);
  });

  test('has no change where there was no revenue to compare with', () => {
    const company = readRevenues(MARKET_LISTS.revenues).find(({ symbol }) => symbol === '6838');
    expect(company).toMatchObject({ changeMonth: null, changeYear: null, revenue: 87 });
  });

  test('refuses a list without the columns', () => {
    expect(() => readRevenues([{ 公司代號: '1101' }])).toThrow('資料年月');
  });
});

describe('readHolderDistributions', () => {
  test('gathers the sizes of each security, without the correction and the total', () => {
    const stock = readHolderDistributions(MARKET_LISTS.holders).find(
      ({ symbol }) => symbol === '2330',
    );
    expect(stock?.date).toBe('2026-12-24');
    expect(stock?.holders).toHaveLength(15);
    expect(stock?.holders[0]).toBe(2790239);
    expect(stock?.percents[14]).toBe(84.09);
    expect(stock?.percents.reduce((sum, percent) => sum + percent, 0)).toBeCloseTo(100, 0);
  });

  test('keeps the securities apart', () => {
    expect(readHolderDistributions(MARKET_LISTS.holders)).toHaveLength(2);
  });

  test('refuses a list with other columns', () => {
    expect(() => readHolderDistributions('資料日期,證券代號\n20261224,2330')).toThrow(
      'other columns',
    );
  });
});
