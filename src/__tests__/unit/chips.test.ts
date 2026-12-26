import { describe, expect, test } from 'vite-plus/test';
import { findInvestor, getNet, groupHolders, hasChips, listStreaks } from '../../market/chips.ts';
import { readHolderDistributions } from '../../market/fundamentals.ts';
import { MARKET_LISTS } from '../__mocks__/market-lists.ts';

describe('hasChips', () => {
  test.each(['bond_etf', 'etf', 'etn', 'preferred', 'reit', 'stock', 'tdr'] as const)(
    'covers a Taiwan %s, but nothing abroad',
    (type) => {
      expect(hasChips({ market: 'tw', type })).toBe(true);
      expect(hasChips({ market: 'us', type })).toBe(false);
    },
  );

  test('leaves out an index', () => {
    expect(hasChips({ market: 'tw', type: 'index' })).toBe(false);
  });
});

describe('groupHolders', () => {
  const [week] = readHolderDistributions(MARKET_LISTS.holders).filter(
    ({ symbol }) => symbol === '2330',
  );

  test('adds up the sizes without losing any', () => {
    const groups = groupHolders([week]);
    expect(groups).toHaveLength(5);
    expect(groups.reduce((total, { percent }) => total + percent, 0)).toBeCloseTo(100, 0);
    expect(groups.reduce((total, { holders }) => total + holders, 0)).toBe(
      week.holders.reduce((total, count) => total + count, 0),
    );
    expect(groups.at(-1)).toEqual({
      change: null,
      holders: 1467,
      label: '超過 1,000 張',
      percent: 84.09,
    });
  });

  test('measures the change from the week before', () => {
    const next = { ...week, percents: week.percents.with(14, 84.59) };
    expect(groupHolders([week, next]).map(({ change }) => change)).toEqual([0, 0, 0, 0, 0.5]);
  });

  test('has no groups without weeks', () => {
    expect(groupHolders([])).toEqual([]);
  });
});

describe('listStreaks', () => {
  test('counts on while one side lasts, and starts over with the other', () => {
    expect(listStreaks([5, 0.2, -1, -2, 4])).toEqual([1, 2, -1, -2, 1]);
  });

  test('ends on a day without a trade', () => {
    expect(listStreaks([2, 0, 0, 1])).toEqual([1, 0, 0, 1]);
  });

  test('has nothing to count without days', () => {
    expect(listStreaks([])).toEqual([]);
  });
});

describe('getNet', () => {
  const day = {
    date: '2026-12-24',
    dealer: 652.926,
    foreign: 3014.681,
    margin: 27_570,
    short: 19,
    trust: -134.312,
  };

  test('reads one of them, or the three together', () => {
    expect(getNet(day, 'trust')).toBe(-134.312);
    expect(getNet(day, 'total')).toBeCloseTo(3533.295);
  });

  test('goes by the names the settings show, and takes all three for one it does not know', () => {
    expect(['外資', '投信', '自營商', '三大法人', undefined].map(findInvestor)).toEqual([
      'foreign',
      'trust',
      'dealer',
      'total',
      'total',
    ]);
  });
});
