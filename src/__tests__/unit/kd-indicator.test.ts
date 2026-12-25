import { describe, expect, it } from 'vite-plus/test';
import { calculateKd } from '../../chart/kd-indicator.ts';

const PERIODS = { dSmoothing: 3, kSmoothing: 3, period: 3 };

describe('calculateKd', () => {
  it('should start both lines at 50 and move them a third of the way', () => {
    const { d, k } = calculateKd(
      { close: [2, 3, 5, 1], high: [3, 4, 5, 4], low: [1, 2, 3, 1] },
      PERIODS,
    );
    // The first RSV is 100, the second 0.
    expect(k[2]).toBeCloseTo(50 + 50 / 3, 10);
    expect(d[2]).toBeCloseTo(50 + 50 / 9, 10);
    expect(k[3]).toBeCloseTo((50 + 50 / 3) * (2 / 3), 10);
  });

  it('should have no values before the first full period', () => {
    const { d, k } = calculateKd({ close: [1, 2, 3], high: [1, 2, 3], low: [1, 2, 3] }, PERIODS);
    expect(k.slice(0, 2)).toEqual([undefined, undefined]);
    expect(d.slice(0, 2)).toEqual([undefined, undefined]);
    expect(k[2]).toBeDefined();
  });

  it('should stay at 50 while the price does not move', () => {
    const flat = [7, 7, 7, 7, 7];
    const { d, k } = calculateKd({ close: flat, high: flat, low: flat }, PERIODS);
    expect(k.at(-1)).toBe(50);
    expect(d.at(-1)).toBe(50);
  });

  it('should return empty lines without bars', () => {
    expect(calculateKd({ close: [], high: [], low: [] }, PERIODS)).toEqual({ d: [], k: [] });
  });
});
