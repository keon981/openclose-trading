import { describe, expect, test } from 'vite-plus/test';
import {
  describeRange,
  METRIC_IDS,
  pickStocks,
  sortStocks,
  type MetricId,
  type ScreenRow,
  type StockMetrics,
} from '../../market/screening.ts';

const NOTHING = Object.fromEntries(METRIC_IDS.map((id) => [id, null])) as StockMetrics;

const createRow = (
  symbol: string,
  metrics: Partial<StockMetrics>,
  industry = '半導體業',
): ScreenRow => ({ industry, metrics: { ...NOTHING, ...metrics }, name: symbol, symbol });

const ROWS = [
  createRow('2330', { change: 2.66, peRatio: 21.58, volume: 14879 }),
  createRow('1101', { change: -1.2, peRatio: 69.29, volume: 9000 }, '水泥工業'),
  createRow('6488', { change: 1.55, peRatio: null, volume: 2979 }),
];

const pick = (
  ranges: { max?: number; metric: MetricId; min?: number }[],
  industry: string | null = null,
): string[] =>
  pickStocks(ROWS, {
    industry,
    ranges: ranges.map(({ max = null, metric, min = null }) => ({ max, metric, min })),
  }).map(({ symbol }) => symbol);

describe('pickStocks', () => {
  test('keeps the stocks that meet every condition', () => {
    expect(pick([{ metric: 'change', min: 1 }])).toEqual(['2330', '6488']);
    expect(
      pick([
        { metric: 'change', min: 1 },
        { metric: 'volume', min: 5000 },
      ]),
    ).toEqual(['2330']);
  });

  test('takes both ends of a range as within it', () => {
    expect(pick([{ max: 2.66, metric: 'change', min: 1.55 }])).toEqual(['2330', '6488']);
  });

  test('leaves out a stock without the figure', () => {
    expect(pick([{ max: 100, metric: 'peRatio' }])).toEqual(['2330', '1101']);
  });

  test('ignores a condition without a range', () => {
    expect(pick([{ metric: 'peRatio' }])).toHaveLength(3);
  });

  test('narrows down to an industry', () => {
    expect(pick([], '水泥工業')).toEqual(['1101']);
    expect(pick([{ metric: 'change', min: 0 }], '水泥工業')).toEqual([]);
  });
});

describe('sortStocks', () => {
  const sort = (isDescending: boolean): string[] =>
    sortStocks(ROWS, { isDescending, metric: 'peRatio' }).map(({ symbol }) => symbol);

  test('orders either way with the stocks without the figure last', () => {
    expect(sort(true)).toEqual(['1101', '2330', '6488']);
    expect(sort(false)).toEqual(['2330', '1101', '6488']);
  });

  test('leaves the rows it was given alone', () => {
    sort(true);
    expect(ROWS[0].symbol).toBe('2330');
  });

  test('has nothing to order without rows', () => {
    expect(sortStocks([], { isDescending: true, metric: 'close' })).toEqual([]);
  });
});

describe('describeRange', () => {
  test('puts the unit after the number', () => {
    expect(describeRange({ max: null, metric: 'foreignStreak', min: 3 })).toBe('外資連買賣 ≥ 3 日');
    expect(describeRange({ max: 5, metric: 'change', min: null })).toBe('漲跌幅 ≤ 5%');
    expect(describeRange({ max: 15, metric: 'peRatio', min: 8 })).toBe('本益比 8 至 15 倍');
  });

  test('names the outcome picked', () => {
    expect(describeRange({ max: 1, metric: 'kdCross', min: 1 })).toBe('KD 交叉：黃金交叉');
    expect(describeRange({ max: -1, metric: 'averages', min: -1 })).toBe('均線排列：空頭排列');
  });

  test('is the name of the metric alone until it has a range', () => {
    expect(describeRange({ max: null, metric: 'rsi', min: null })).toBe('RSI(14)');
  });
});
