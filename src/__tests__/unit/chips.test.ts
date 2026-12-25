import { describe, expect, test } from 'vite-plus/test';
import { groupHolders } from '../../market/chips.ts';
import { readHolderDistributions } from '../../market/fundamentals.ts';
import { MARKET_LISTS } from '../__mocks__/market-lists.ts';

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
