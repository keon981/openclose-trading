import { describe, expect, test } from 'vite-plus/test';
import { countStreak } from '../../market/chips.ts';
import { METRIC_IDS } from '../../market/screening.ts';
import { calculateMetrics, type StockHistory } from '../../market/stock-metrics.ts';

const createHistory = (close: number[], changes: Partial<StockHistory> = {}): StockHistory => ({
  close,
  flows: { dealer: [], foreign: [], trust: [] },
  hasTraded: true,
  high: close.map((price) => price + 1),
  holdings: [],
  low: close.map((price) => price - 1),
  margins: [],
  revenue: { revenueCumulative: null, revenueMonth: null, revenueYear: null },
  turnover: 0,
  valuation: { dividendYield: null, pbRatio: null, peRatio: null },
  volume: close.map(() => 1_000_000),
  ...changes,
});

const count = (length: number, getPrice: (index: number) => number): number[] =>
  Array.from({ length }, (_, index) => getPrice(index));

const RISING = createHistory(count(300, (index) => 100 + index));
const FALLING = createHistory(count(300, (index) => 500 - index));

describe('calculateMetrics', () => {
  test('gives every metric', () => {
    expect(Object.keys(calculateMetrics(RISING)).toSorted()).toEqual(METRIC_IDS.toSorted());
  });

  test('measures the moves against earlier closes', () => {
    const metrics = calculateMetrics(RISING);
    expect(metrics.close).toBe(399);
    expect(metrics.change).toBe(0.25);
    expect(metrics.change240).toBe(150.94);
    expect(metrics.bias5).toBe(0.5);
  });

  test('tells averages in order from averages in reverse', () => {
    expect(calculateMetrics(RISING).averages).toBe(1);
    expect(calculateMetrics(FALLING).averages).toBe(-1);
  });

  test('counts the days of a new high or low, up to a year', () => {
    expect(calculateMetrics(RISING)).toMatchObject({ newHigh: 240, newLow: 0 });
    expect(calculateMetrics(createHistory([5, 9, 6, 7, 8]))).toMatchObject({
      newHigh: 2,
      newLow: 0,
    });
    expect(calculateMetrics(createHistory([5, 5]))).toMatchObject({ newHigh: 0, newLow: 0 });
  });

  test('has no distance to the high and low of a year before there is one', () => {
    const [short, year] = [239, 240].map((length) =>
      calculateMetrics(createHistory(count(length, (index) => 100 + index))),
    );
    expect(short).toMatchObject({ newHigh: 238, toHigh: null, toLow: null });
    expect(year).toMatchObject({ toHigh: -0.29, toLow: 242.42 });
  });

  test('sees the averages cross on the day they do alone', () => {
    const turning = [...count(40, (index) => 100 - index), 90, 100];
    const crossings = [turning.slice(0, -1), turning, [...turning, 101]].map(
      (close) => calculateMetrics(createHistory(close)).averagesCross,
    );
    expect(crossings).toEqual([0, 1, 0]);
  });

  test('has none of what a new listing is too young for', () => {
    expect(calculateMetrics(createHistory([10, 11, 12]))).toMatchObject({
      averages: null,
      bias20: null,
      change: 9.09,
      change20: null,
      k: null,
      rsi: null,
      volumeRatio: null,
    });
  });

  test('has no volume on the newest day for a stock that did not trade on it', () => {
    const close = count(12, (index) => 100 + index);
    const [traded, idle] = [true, false].map((hasTraded) =>
      calculateMetrics(createHistory(close, { hasTraded, turnover: 200_000_000 })),
    );
    expect(traded).toMatchObject({ turnover: 2, volume: 1000, volumeRatio: 1 });
    // The rest is as of the last day it traded.
    expect(idle).toEqual({ ...traded, turnover: 0, volume: 0, volumeRatio: 0 });
  });

  test('sums the net buying and measures the margin trading', () => {
    const metrics = calculateMetrics(
      createHistory([10, 11], {
        flows: {
          dealer: [0, 0, 0, 0, 0, 0],
          foreign: [9_000_000, -1_000_000, 1_000_000, 2_000_000, 3_000_000, 4_000_000],
          trust: [0, 0, 0, 0, -1_000_000, -2_000_000],
        },
        holdings: [
          { date: '2026-12-18', percent: 61.2 },
          { date: '2026-12-24', percent: 62.5 },
        ],
        margins: [100, 90, 80, 90, 100, 120].map((margin) => ({ margin, short: 6 })),
      }),
    );
    expect(metrics).toMatchObject({
      bigHolders: 62.5,
      bigHoldersChange: 1.3,
      dealer5: 0,
      foreign: 4000,
      foreign5: 9000,
      foreignStreak: 4,
      marginChange5: 20,
      shortRatio: 5,
      trustStreak: -2,
    });
  });

  test.each([
    ['the newest list lacks the level', '2026-12-18', 61.2, null, null],
    ['the list before lacks it', '2026-12-18', null, 62.5, 62.5],
    ['both lack it', '2026-12-18', null, null, null],
    ['a week is missing in between', '2026-12-11', 61.2, 62.5, 62.5],
  ])('has no weekly change when %s', (_reason, date, before, last, bigHolders) => {
    const holdings = [
      { date, percent: before },
      { date: '2026-12-24', percent: last },
    ];
    const metrics = calculateMetrics(createHistory([10, 11], { holdings }));
    expect(metrics).toMatchObject({ bigHolders, bigHoldersChange: null });
  });

  test('has no chips where there are no reports', () => {
    expect(calculateMetrics(createHistory([10, 11]))).toMatchObject({
      bigHolders: null,
      foreign: null,
      foreignStreak: null,
      marginChange5: null,
      shortRatio: null,
    });
  });
});

describe('countStreak', () => {
  test('counts the days bought in a row', () => {
    expect(countStreak([-1, 2, 3, 4])).toBe(3);
  });

  test('counts the days sold in a row as negative', () => {
    expect(countStreak([-1, -2])).toBe(-2);
  });

  test('is zero without a trade on the last day, or without days', () => {
    expect(countStreak([1, 2, 0])).toBe(0);
    expect(countStreak([])).toBe(0);
  });
});
