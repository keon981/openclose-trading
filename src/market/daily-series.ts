import { getTradingDate } from './sessions.ts';
import type { Bar, BarSource, Instrument, QuoteSnapshot } from './types.ts';

export type DayQuote = Pick<
  QuoteSnapshot,
  'high' | 'isMarketClosed' | 'last' | 'low' | 'open' | 'time' | 'volume'
>;

export interface SeriesState {
  /** When the source was last asked for new days. */
  checkedAt: number;
  /** The date of the newest bar, as 00:00 UTC. */
  newest: number;
  source: BarSource;
}

interface Moment {
  instrument: Pick<Instrument, 'timeZone' | 'type'>;
  now?: number;
  quote: DayQuote | undefined;
}

const DAY = 24 * 60 * 60_000;
/** How long to wait before asking again for a day the source did not have yet. */
const UNPUBLISHED_RETRY = 30 * 60_000;

interface Keys {
  /** The broker there is a key for. */
  broker?: 'fubon' | 'fugle';
  hasFinMind: boolean;
}

/**
 * Where to get daily bars, the best first: the most accurate, and of those the one that goes back
 * the furthest. FinMind only adjusts prices for those who pay.
 */
export const getDailySources = (
  { type }: Pick<Instrument, 'type'>,
  isAdjusted: boolean,
  { broker, hasFinMind }: Keys,
): BarSource[] => {
  const brokers = broker ? [broker] : [];
  if (type === 'index') {
    return ['yahoo', ...brokers];
  }
  return isAdjusted && !hasFinMind ? [...brokers, 'yahoo'] : ['finmind', ...brokers, 'yahoo'];
};

const getWeekdayBefore = (date: number): number => {
  const day = date - DAY;
  return [0, 6].includes(new Date(day).getUTCDay()) ? getWeekdayBefore(day) : day;
};

/** Drops the bar of today for as long as its prices may still change. */
export const keepFinalBars = (
  bars: Bar[],
  { instrument, now = Date.now(), quote }: Moment,
): Bar[] => {
  const today = getTradingDate(now, instrument);
  const isOver = quote?.isMarketClosed && getTradingDate(quote.time, instrument) === today;
  return isOver ? bars : bars.filter(({ time }) => time < today);
};

/** Whether there is no point in asking the source for new days now. */
export const isSeriesCurrent = (
  { checkedAt, newest }: Pick<SeriesState, 'checkedAt' | 'newest'>,
  { instrument, now = Date.now(), quote }: Moment,
): boolean => {
  const today = getTradingDate(now, instrument);
  // The quote of a closed market is of the last day it traded, which tells the holidays.
  const due = quote?.isMarketClosed
    ? getTradingDate(quote.time, instrument)
    : getWeekdayBefore(today);
  if (newest >= due) {
    return true;
  }
  // While the market trades no other day comes out, so once is enough.
  return quote && !quote.isMarketClosed
    ? getTradingDate(checkedAt, instrument) === today
    : now - checkedAt < UNPUBLISHED_RETRY;
};

/** Puts the bar of the quote's day after the last one, unless that day is there already. */
export const addQuoteBar = (bars: Bar[], { instrument, quote }: Moment): Bar[] => {
  const last = bars.at(-1);
  if (!last || !quote?.open || quote.high === null || quote.low === null) {
    return bars;
  }
  const time = getTradingDate(quote.time, instrument);
  const { high, last: close, low, open, volume } = quote;
  return time > last.time ? [...bars, { close, high, low, open, time, volume: volume ?? 0 }] : bars;
};
