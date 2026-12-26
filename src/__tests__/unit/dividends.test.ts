import { describe, expect, it, vi } from 'vite-plus/test';
import { adjustIntradayBars, paysDividends } from '../../market/dividends.ts';
import { createCache } from '../../server/cache.ts';

const CALENDAR = { timeZone: 'Asia/Taipei', type: 'stock' };

const toBar = (time: string, price: number) => ({
  close: price,
  high: price,
  low: price,
  open: price,
  time: Date.parse(time),
  volume: 5,
});

describe('adjustIntradayBars', () => {
  const bars = [
    toBar('2026-12-09T05:00:00Z', 100),
    toBar('2026-12-10T01:00:00Z', 100),
    toBar('2026-12-11T01:00:00Z', 100),
  ];

  it('scales each bar by the factor of its trading day, but not its volume', () => {
    const factors = new Map([
      [Date.UTC(2026, 11, 9), 0.5],
      [Date.UTC(2026, 11, 10), 1],
    ]);
    const adjusted = adjustIntradayBars(bars, factors, CALENDAR);
    expect(adjusted.map(({ close }) => close)).toEqual([50, 100, 100]);
    expect(adjusted[0]).toEqual({ ...bars[0], close: 50, high: 50, low: 50, open: 50 });
  });

  it('takes the factor of the next day for a day without one', () => {
    const factors = new Map([[Date.UTC(2026, 11, 11), 0.8]]);
    expect(adjustIntradayBars(bars, factors, CALENDAR).map(({ close }) => close)).toEqual([
      80, 80, 80,
    ]);
  });

  it('goes on from the factor after a page of older bars, not from 1', () => {
    const factors = new Map([
      [Date.UTC(2026, 11, 9), 0.4],
      [Date.UTC(2026, 11, 14), 0.5],
      [Date.UTC(2026, 11, 15), 1],
    ]);
    const closes = adjustIntradayBars(bars, factors, CALENDAR).map(({ close }) => close);
    expect(closes).toEqual([40, 50, 50]);
    expect(adjustIntradayBars([], factors, CALENDAR)).toEqual([]);
  });

  it('leaves prices alone when there are no factors', () => {
    expect(adjustIntradayBars(bars, new Map(), CALENDAR)).toEqual(bars);
  });
});

describe('paysDividends', () => {
  it.each([
    ['tw', 'stock', true],
    ['us', 'etf', true],
    ['tw', 'bond_etf', true],
    ['tw', 'reit', true],
    ['tw', 'preferred', true],
    ['tw', 'tdr', true],
    ['tw', 'etn', false],
    ['tw', 'index', false],
    ['crypto', 'crypto', false],
    ['futures', 'futures', false],
  ] as const)('%s %s: %s', (market, type, expected) => {
    expect(paysDividends({ market, type })).toBe(expected);
  });
});

describe('createCache', () => {
  it('asks once while an answer is fresh', async () => {
    const remember = createCache<number>(2);
    const load = vi.fn<() => Promise<number>>().mockResolvedValue(1);
    await remember('a', 1000, load);
    await expect(remember('a', 1000, load)).resolves.toBe(1);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('asks again once it has expired', async () => {
    const remember = createCache<number>(2);
    const load = vi.fn<() => Promise<number>>().mockResolvedValue(1);
    await remember('a', 0, load);
    await remember('a', 0, load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('forgets the oldest answer when it is full', async () => {
    const remember = createCache<string>(2);
    const load = vi.fn<() => Promise<string>>().mockResolvedValue('');
    for (const key of ['a', 'b', 'c', 'a']) {
      await remember(key, 1000, load);
    }
    expect(load).toHaveBeenCalledTimes(4);
  });

  it('keeps nothing of a failure', async () => {
    const remember = createCache<number>(2);
    const load = vi.fn<() => Promise<number>>();
    load.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(2);
    await expect(remember('a', 1000, load)).rejects.toThrow('down');
    await expect(remember('a', 1000, load)).resolves.toBe(2);
  });
});
