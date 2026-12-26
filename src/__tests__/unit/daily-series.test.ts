import { describe, expect, it } from 'vite-plus/test';
import {
  addQuoteBar,
  getDailySources,
  isSeriesCurrent,
  keepFinalBars,
  type DayQuote,
} from '../../market/daily-series.ts';
import type { Bar } from '../../market/types.ts';

const instrument = { timeZone: 'Asia/Taipei', type: 'stock' } as const;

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
  isMarketClosed: true,
  last: 14,
  low: 13,
  open: 13.5,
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

  it('should put what the keys open before Yahoo, except for an index', () => {
    const keys = { broker: 'fugle', hasFinMind: true } as const;
    expect(getDailySources({ type: 'stock' }, true, keys)).toEqual(['finmind', 'fugle', 'yahoo']);
    expect(getDailySources({ type: 'stock' }, true, { ...keys, hasFinMind: false })).toEqual([
      'fugle',
      'yahoo',
    ]);
    expect(getDailySources({ type: 'index' }, false, keys)).toEqual(['yahoo', 'fugle']);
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

describe('addQuoteBar', () => {
  const bars = [toBar('2026-12-23')];

  it('should add the day of the quote', () => {
    expect(addQuoteBar(bars, { instrument, quote: toQuote('2026-12-24T13:30') })).toEqual([
      ...bars,
      { close: 14, high: 15, low: 13, open: 13.5, time: day('2026-12-24'), volume: 500 },
    ]);
  });

  it('should leave the bars as they are for a day they have, or without an open', () => {
    const add = (quote?: DayQuote) => addQuoteBar(bars, { instrument, quote });
    expect(add(toQuote('2026-12-23T13:30'))).toBe(bars);
    expect(add(toQuote('2026-12-24T09:00', { open: null }))).toBe(bars);
    expect(add()).toBe(bars);
  });
});
