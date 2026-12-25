import { describe, expect, it } from 'vite-plus/test';
import {
  alignToSession,
  groupDays,
  isIntraday,
  mergeBars,
  startOfPeriod,
} from '../../market/bars.ts';
import type { Bar } from '../../market/types.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const toBar = (time: number, bar: Partial<Bar> = {}): Bar => ({
  close: 10,
  high: 12,
  low: 9,
  open: 11,
  time,
  volume: 100,
  ...bar,
});

describe('alignToSession', () => {
  const taiwan = {
    end: Date.parse('2026-12-24T05:30:00Z'),
    start: Date.parse('2026-12-24T01:00:00Z'),
  };

  it('should move the price of the moment to the start of its interval', () => {
    const time = Date.parse('2026-12-24T02:37:12Z');
    expect(alignToSession(time, 30 * MINUTE, [taiwan])).toBe(Date.parse('2026-12-24T02:30:00Z'));
  });

  it('should count the intervals from the open instead of the full hour', () => {
    const newYork = {
      end: Date.parse('2026-12-23T21:00:00Z'),
      start: Date.parse('2026-12-23T14:30:00Z'),
    };
    const time = Date.parse('2026-12-23T16:05:00Z');
    expect(alignToSession(time, HOUR, [newYork])).toBe(Date.parse('2026-12-23T15:30:00Z'));
  });

  it('should put the closing print into the last interval of the day', () => {
    expect(alignToSession(taiwan.end, 30 * MINUTE, [taiwan])).toBe(
      Date.parse('2026-12-24T05:00:00Z'),
    );
  });

  it('should not take the end of a futures day for a closing print', () => {
    const futures = {
      end: Date.parse('2026-12-23T22:00:00Z'),
      start: Date.parse('2026-12-22T23:00:00Z'),
    };
    expect(alignToSession(futures.end, HOUR, [futures])).toBe(futures.end);
  });

  it('should keep to the clock when no session is known', () => {
    const time = Date.parse('2026-12-24T02:37:12Z');
    expect(alignToSession(time, 5 * MINUTE, [])).toBe(Date.parse('2026-12-24T02:35:00Z'));
  });
});

describe('startOfPeriod', () => {
  it('should start a week on its Monday, also across the new year', () => {
    expect(startOfPeriod(Date.UTC(2027, 0, 1), 'week')).toBe(Date.UTC(2026, 11, 28));
  });

  it('should count a Sunday to the week before it', () => {
    expect(startOfPeriod(Date.UTC(2026, 11, 27), 'week')).toBe(Date.UTC(2026, 11, 21));
  });

  it('should start a month on its first day', () => {
    expect(startOfPeriod(Date.UTC(2026, 11, 25), 'month')).toBe(Date.UTC(2026, 11, 1));
  });

  it('should drop the time of a day', () => {
    expect(startOfPeriod(Date.UTC(2026, 11, 25, 13, 30), 'day')).toBe(Date.UTC(2026, 11, 25));
  });
});

describe('mergeBars', () => {
  it('should join the bars that share a time', () => {
    const bars = [
      toBar(0, { close: 11, high: 12, low: 10, open: 10, volume: 5 }),
      toBar(0, { close: 9, high: 13, low: 8, open: 11, volume: 7 }),
      toBar(1),
    ];
    expect(mergeBars(bars)).toEqual([
      { close: 9, high: 13, low: 8, open: 10, time: 0, volume: 12 },
      toBar(1),
    ]);
  });

  it('should leave the bars it was given as they are', () => {
    const bars = [toBar(0), toBar(0, { high: 20 })];
    mergeBars(bars);
    expect(bars[0].high).toBe(12);
  });

  it('should return nothing for nothing', () => {
    expect(mergeBars([])).toEqual([]);
  });
});

describe('isIntraday', () => {
  it('should tell minutes and hours from days', () => {
    expect(['1m', '30m', '1h'].every(isIntraday)).toBe(true);
    expect(['1d', '1w'].some(isIntraday)).toBe(false);
  });

  it('should not take months for minutes', () => {
    expect(isIntraday('1M')).toBe(false);
  });

  it('should count a chart without a timeframe as daily', () => {
    expect(isIntraday(undefined)).toBe(false);
  });
});

describe('groupDays', () => {
  const days = ['2026-11-30', '2026-12-01', '2026-12-04', '2026-12-07'].map((date) => ({ date }));
  const getDates = (groups: ReturnType<typeof groupDays>, bar: string): string[] | undefined =>
    groups.get(Date.parse(bar))?.map(({ date }) => date);

  it('should give each day a group of its own on a daily chart', () => {
    const groups = groupDays(days, '1d');
    expect(groups.size).toBe(4);
    expect(getDates(groups, '2026-12-04')).toEqual(['2026-12-04']);
  });

  it('should gather a week under its Monday, across a change of month', () => {
    const groups = groupDays(days, '1w');
    expect(getDates(groups, '2026-11-30')).toEqual(['2026-11-30', '2026-12-01', '2026-12-04']);
    expect(getDates(groups, '2026-12-07')).toEqual(['2026-12-07']);
  });

  it('should gather a month under its first day', () => {
    const groups = groupDays(days, '1M');
    expect(getDates(groups, '2026-11-01')).toEqual(['2026-11-30']);
    expect(getDates(groups, '2026-12-01')).toEqual(['2026-12-01', '2026-12-04', '2026-12-07']);
  });

  it('should keep the days apart on an intraday chart, whose bars are looked up by date', () => {
    expect(groupDays(days, '5m').size).toBe(4);
  });

  it('should have no groups without days', () => {
    expect(groupDays([], '1w').size).toBe(0);
  });
});
