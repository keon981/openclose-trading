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
  const state = { checkedAt: at('2026-12-23T18:00'), source: 'finmind' } as const;

  it('should be when it has the last day the quote knows of, over a holiday too', () => {
    const quote = toQuote('2026-12-24T13:30');
    const now = at('2026-12-25T20:00');
    expect(
      isSeriesCurrent({ ...state, newest: day('2026-12-24') }, { instrument, now, quote }),
    ).toBe(true);
  });

  it('should ask again half an hour after the source did not have the day yet', () => {
    const quote = toQuote('2026-12-24T13:30');
    const asked = { ...state, checkedAt: at('2026-12-24T14:00'), newest: day('2026-12-23') };
    const check = (clock: string) => isSeriesCurrent(asked, { instrument, now: at(clock), quote });
    expect(check('2026-12-24T14:29')).toBe(true);
    expect(check('2026-12-24T14:31')).toBe(false);
  });

  it('should ask once a day at most while the market trades', () => {
    const quote = toQuote('2026-12-28T10:00', { isMarketClosed: false });
    const now = at('2026-12-28T10:20');
    const check = (newest: string, checkedAt = state.checkedAt) =>
      isSeriesCurrent({ ...state, checkedAt, newest: day(newest) }, { instrument, now, quote });
    expect(check('2026-12-25')).toBe(true);
    // Friday was a holiday, which nothing here can tell.
    expect(check('2026-12-24')).toBe(false);
    expect(check('2026-12-24', at('2026-12-28T09:05'))).toBe(true);
  });

  it('should go by the weekday before while there is no quote', () => {
    const now = at('2026-12-28T10:20');
    const check = (newest: string) =>
      isSeriesCurrent({ ...state, newest: day(newest) }, { instrument, now, quote: undefined });
    expect(check('2026-12-25')).toBe(true);
    expect(check('2026-12-24')).toBe(false);
  });
});

describe('keepFinalBars', () => {
  const bars = [toBar('2026-12-23'), toBar('2026-12-24')];

  it('should drop today until its last prices are in', () => {
    const now = at('2026-12-24T13:40');
    const keep = (quote?: DayQuote) => keepFinalBars(bars, { instrument, now, quote });
    expect(keep()).toEqual([bars[0]]);
    expect(keep(toQuote('2026-12-24T13:20', { isMarketClosed: false }))).toEqual([bars[0]]);
    expect(keep(toQuote('2026-12-23T13:30'))).toEqual([bars[0]]);
    expect(keep(toQuote('2026-12-24T13:30'))).toEqual(bars);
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
