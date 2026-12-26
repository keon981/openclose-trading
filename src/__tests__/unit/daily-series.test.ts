import { describe, expect, it } from 'vite-plus/test';
import {
  formLiveBar,
  getDailySources,
  isSeriesCurrent,
  keepFinalBars,
  type DayQuote,
} from '../../market/daily-series.ts';
import type { Bar } from '../../market/types.ts';

const instrument = {
  market: 'tw',
  sourceSymbol: '2330.TW',
  timeZone: 'Asia/Taipei',
  type: 'stock',
} as const;

const day = (date: string): number => Date.parse(date);
const at = (clock: string): number => Date.parse(`${clock}:00+08:00`);

const toBar = (date: string): Bar => ({
  close: 10,
  high: 12,
  low: 9,
  open: 11,
  time: day(date),
  volume: 100,
});

const toQuote = (clock: string, quote: Partial<DayQuote> = {}): DayQuote => ({
  high: 15,
  last: 14,
  low: 13,
  open: 13.5,
  prevClose: 10,
  time: at(clock),
  volume: 500,
  ...quote,
});

describe('getDailySources', () => {
  it('should take FinMind for prices as they traded, and Yahoo for the rest', () => {
    const keys = { hasFinMind: false };
    expect(getDailySources({ type: 'stock' }, false, keys)).toEqual(['finmind', 'yahoo']);
    expect(getDailySources({ type: 'etf' }, true, keys)).toEqual(['yahoo']);
    expect(getDailySources({ type: 'index' }, false, keys)).toEqual(['yahoo']);
  });

  it('should put what the keys open before Yahoo, for an index as well', () => {
    const keys = { broker: 'fugle', hasFinMind: true } as const;
    expect(getDailySources({ type: 'stock' }, true, keys)).toEqual(['finmind', 'fugle', 'yahoo']);
    expect(getDailySources({ type: 'stock' }, true, { ...keys, hasFinMind: false })).toEqual([
      'fugle',
      'yahoo',
    ]);
    expect(getDailySources({ type: 'index' }, false, keys)).toEqual(['fugle', 'yahoo']);
  });
});

describe('isSeriesCurrent', () => {
  const check = (newest: string, checked: string, now: string): boolean =>
    isSeriesCurrent({ checkedAt: at(checked), newest: day(newest) }, at(now));

  it('should want the day itself once its prices are settled, whatever quote is stored', () => {
    expect(check('2026-12-23', '2026-12-24T10:00', '2026-12-24T13:59')).toBe(true);
    expect(check('2026-12-23', '2026-12-24T10:00', '2026-12-24T14:00')).toBe(false);
    expect(check('2026-12-24', '2026-12-24T10:00', '2026-12-24T14:00')).toBe(true);
  });

  it('should ask again half an hour after the source did not have the day yet', () => {
    expect(check('2026-12-23', '2026-12-24T14:00', '2026-12-24T14:29')).toBe(true);
    expect(check('2026-12-23', '2026-12-24T14:00', '2026-12-24T14:31')).toBe(false);
  });

  it('should ask once at most while the market trades', () => {
    const now = '2026-12-28T10:20';
    expect(check('2026-12-25', '2026-12-23T18:00', now)).toBe(true);
    // Friday was a holiday, which nothing here can tell.
    expect(check('2026-12-24', '2026-12-28T00:05', now)).toBe(false);
    expect(check('2026-12-24', '2026-12-28T09:05', now)).toBe(true);
  });

  it('should go by the Friday before over a weekend', () => {
    expect(check('2026-12-25', '2026-12-23T18:00', '2026-12-27T20:00')).toBe(true);
    expect(check('2026-12-24', '2026-12-23T18:00', '2026-12-27T20:00')).toBe(false);
  });
});

describe('keepFinalBars', () => {
  const bars = [toBar('2026-12-23'), toBar('2026-12-24')];

  it('should drop today until its last prices are in', () => {
    expect(keepFinalBars(bars, 'yahoo', at('2026-12-24T13:59'))).toEqual([bars[0]]);
    expect(keepFinalBars(bars, 'fugle', at('2026-12-24T13:59'))).toEqual([bars[0]]);
    expect(keepFinalBars(bars, 'yahoo', at('2026-12-24T14:00'))).toEqual(bars);
    expect(keepFinalBars(bars, 'yahoo', at('2026-12-25T00:05'))).toEqual(bars);
  });

  it('should keep what FinMind has, which is only ever final', () => {
    expect(keepFinalBars(bars, 'finmind', at('2026-12-24T13:40'))).toEqual(bars);
  });
});

describe('formLiveBar', () => {
  const NOW = at('2026-12-24T10:00');
  const quote = toQuote('2026-12-24T10:00');
  const series = {
    instrument,
    isAdjusted: false,
    newest: toBar('2026-12-23'),
    source: 'fugle',
    unit: 'day',
  } as const;
  const today = { close: 14, high: 15, low: 13, open: 13.5, time: day('2026-12-24'), volume: 500 };

  it('should make the day of its quote while the market trades', () => {
    expect(formLiveBar(quote, series, NOW)).toEqual(today);
    expect(formLiveBar(toQuote('2026-12-24T13:30'), series, at('2026-12-24T13:33'))).toEqual(today);
  });

  it('should make none of an old quote, once the market has closed, or without an open', () => {
    expect(formLiveBar(toQuote('2026-12-23T13:30'), series, NOW)).toBeUndefined();
    expect(formLiveBar(quote, series, at('2026-12-24T13:40'))).toBeUndefined();
    expect(formLiveBar({ ...quote, open: null }, series, NOW)).toBeUndefined();
  });

  it('should leave a day the source has as it is', () => {
    const newest = toBar('2026-12-24');
    expect(formLiveBar(quote, { ...series, newest }, NOW)).toBeUndefined();
  });

  it('should wait with adjusted bars until they end on the price the day starts from', () => {
    const adjusted = { ...series, isAdjusted: true };
    expect(formLiveBar(quote, adjusted, NOW)).toEqual(today);
    // It goes ex-dividend today: 0.5 less, which the source has not worked in yet.
    expect(formLiveBar({ ...quote, prevClose: 9.5 }, adjusted, NOW)).toBeUndefined();
    expect(formLiveBar({ ...quote, prevClose: null }, adjusted, NOW)).toBeUndefined();
    const newest = { ...toBar('2026-12-23'), close: 9.5 };
    const reworked = formLiveBar({ ...quote, prevClose: 9.5 }, { ...adjusted, newest }, NOW);
    expect(reworked).toEqual(today);
  });

  it('should bring the week up to date, adding the volume a broker leaves out', () => {
    const week = { ...series, newest: { ...toBar('2026-12-21'), high: 20 }, unit: 'week' } as const;
    const expected = { close: 14, high: 20, low: 9, open: 11, time: day('2026-12-21') };
    expect(formLiveBar(quote, week, NOW)).toEqual({ ...expected, volume: 600 });
    expect(formLiveBar(quote, { ...week, source: 'yahoo' }, NOW)?.volume).toBe(100);
  });

  it('should start a new month with its first day', () => {
    const month = { ...series, newest: toBar('2026-11-01'), unit: 'month' } as const;
    expect(formLiveBar(quote, month, NOW)).toEqual({ ...today, time: day('2026-12-01') });
  });
});
