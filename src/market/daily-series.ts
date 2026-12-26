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

interface QuotedDay {
  instrument: Pick<Instrument, 'timeZone' | 'type'>;
  quote: DayQuote | undefined;
}

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
/** Taipei has no summer time. */
const TAIPEI_AHEAD = 8 * HOUR;
const OPENS_AT = 9 * HOUR;
/** Half an hour after the close, when the last prices are in at a source that is 20 minutes late. */
const SETTLED_AT = 14 * HOUR;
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

/** The date in Taipei, as 00:00 UTC, and how long that day has lasted. */
const readTaipeiTime = (now: number): { clock: number; today: number } => {
  const clock = (now + TAIPEI_AHEAD) % DAY;
  return { clock, today: now + TAIPEI_AHEAD - clock };
};

/**
 * Drops the bar of today for as long as its prices may still change. FinMind has none before they
 * are final; of any other source the clock tells. The quote stored last does not: it may be old.
 */
export const keepFinalBars = (bars: Bar[], source: BarSource, now = Date.now()): Bar[] => {
  const { clock, today } = readTaipeiTime(now);
  const isFinal = source === 'finmind' || clock >= SETTLED_AT;
  return isFinal ? bars : bars.filter(({ time }) => time < today);
};

/**
 * Whether there is no point in asking the source for new days now. Any weekday counts as a trading
 * day, as nothing stored tells a holiday from a quote that was not brought up to date.
 */
export const isSeriesCurrent = (
  { checkedAt, newest }: Pick<SeriesState, 'checkedAt' | 'newest'>,
  now = Date.now(),
): boolean => {
  const { clock, today } = readTaipeiTime(now);
  const isWeekday = getWeekdayBefore(today + DAY) === today;
  const due = isWeekday && clock >= SETTLED_AT ? today : getWeekdayBefore(today);
  if (newest >= due) {
    return true;
  }
  // While the market trades no other day comes out, so once is enough.
  const isTrading = isWeekday && clock >= OPENS_AT && clock < SETTLED_AT;
  return isTrading
    ? checkedAt >= today + OPENS_AT - TAIPEI_AHEAD
    : now - checkedAt < UNPUBLISHED_RETRY;
};

/** Puts the bar of the quote's day after the last one, unless that day is there already. */
export const addQuoteBar = (bars: Bar[], { instrument, quote }: QuotedDay): Bar[] => {
  const last = bars.at(-1);
  if (!last || !quote?.open || quote.high === null || quote.low === null) {
    return bars;
  }
  const time = getTradingDate(quote.time, instrument);
  const { high, last: close, low, open, volume } = quote;
  return time > last.time ? [...bars, { close, high, low, open, time, volume: volume ?? 0 }] : bars;
};
