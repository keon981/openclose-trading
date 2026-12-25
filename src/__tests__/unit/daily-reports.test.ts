import { describe, expect, it } from 'vite-plus/test';
import { readFlows, readMargins, readPrices } from '../../market/daily-reports.ts';
import { EXCHANGE_ANSWERS } from '../__mocks__/exchange-answers.ts';

const DAY = '2026-12-24';
const HOLIDAY = '2026-12-25';

describe('readPrices', () => {
  it('reads the prices of the TWSE out of the many tables of its report', () => {
    const prices = readPrices('twse', EXCHANGE_ANSWERS.twsePrices, DAY);
    expect(prices.find(({ symbol }) => symbol === '2330')).toEqual({
      close: 2120,
      high: 2140,
      low: 2095,
      open: 2100,
      symbol: '2330',
      turnover: 31_465_122_842,
      volume: 14_879_244,
    });
  });

  it('reads the prices of the TPEx, whose columns come in another order', () => {
    expect(readPrices('tpex', EXCHANGE_ANSWERS.tpexPrices, DAY)).toEqual([
      {
        close: 524,
        high: 538,
        low: 516,
        open: 538,
        symbol: '6488',
        turnover: 1_566_623_000,
        volume: 2_979_000,
      },
    ]);
  });

  it('leaves out a stock that did not trade', () => {
    const symbols = readPrices('twse', EXCHANGE_ANSWERS.twsePrices, DAY).map(
      ({ symbol }) => symbol,
    );
    expect(symbols.toSorted()).toEqual(['0050', '2330']);
  });

  it('rejects the report of another day', () => {
    expect(() => readPrices('twse', EXCHANGE_ANSWERS.twsePrices, HOLIDAY)).toThrow(
      'Asked for 2026-12-25, got 20261224',
    );
  });

  it('rejects a table whose columns moved', () => {
    const answer = structuredClone(EXCHANGE_ANSWERS.tpexPrices);
    answer.tables[0].fields.reverse();
    expect(() => readPrices('tpex', answer, DAY)).toThrow('No table has the columns');
  });
});

describe('readFlows', () => {
  it('adds up to the total the TWSE gives', () => {
    const [flow] = readFlows('twse', EXCHANGE_ANSWERS.twseFlows, DAY);
    expect(flow).toEqual({ dealer: 652_926, foreign: 3_014_681, symbol: '2330', trust: 134_312 });
    expect(flow.dealer + flow.foreign + flow.trust).toBe(3_801_919);
  });

  it('adds up to the total the TPEx gives', () => {
    const [flow] = readFlows('tpex', EXCHANGE_ANSWERS.tpexFlows, DAY);
    expect(flow).toEqual({ dealer: -49_341, foreign: 109_013, symbol: '6488', trust: 0 });
    expect(flow.dealer + flow.foreign + flow.trust).toBe(59_672);
  });

  it('is empty on a holiday', () => {
    expect(readFlows('twse', EXCHANGE_ANSWERS.twseHoliday, HOLIDAY)).toEqual([]);
    expect(readFlows('tpex', EXCHANGE_ANSWERS.tpexHoliday, HOLIDAY)).toEqual([]);
  });

  it('does not take a refusal for a holiday', () => {
    const refusal = { stat: '查詢日期大於今日，請重新查詢!' };
    expect(() => readFlows('twse', refusal, HOLIDAY)).toThrow('The exchange answered');
  });
});

describe('readMargins', () => {
  it('reads the balances of the TWSE, whose column titles repeat', () => {
    const margins = readMargins('twse', EXCHANGE_ANSWERS.twseMargins, DAY);
    expect(margins.find(({ symbol }) => symbol === '2330')).toEqual({
      margin: 27_570,
      marginLimit: 6_483_091,
      offset: 0,
      short: 19,
      symbol: '2330',
    });
  });

  it('includes funds', () => {
    const margins = readMargins('twse', EXCHANGE_ANSWERS.twseMargins, DAY);
    expect(margins.find(({ symbol }) => symbol === '0050')?.margin).toBe(50_934);
  });

  it('reads the balances of the TPEx', () => {
    expect(readMargins('tpex', EXCHANGE_ANSWERS.tpexMargins, DAY)).toEqual([
      { margin: 7925, marginLimit: 132_028, offset: 0, short: 0, symbol: '6488' },
    ]);
  });
});
