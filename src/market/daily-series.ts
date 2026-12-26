import { startOfPeriod } from './bars.ts';
import { expectsPrices, getTradingDate } from './sessions.ts';
import type { Bar, BarSource, Instrument, QuoteSnapshot } from './types.ts';

export type DayQuote = Pick<
  QuoteSnapshot,
  'high' | 'last' | 'low' | 'open' | 'prevClose' | 'time' | 'volume'
>;

export interface SeriesState {
  /** When the source was last asked for new days. */
  checkedAt: number;
  /** The date of the newest bar, as 00:00 UTC. */
  newest: number;
  source: BarSource;
}

interface QuotedSeries {
  instrument: Pick<Instrument, 'market' | 'sourceSymbol' | 'timeZone' | 'type'>;
  isAdjusted: boolean;
  /** The newest bar the source gave, without anything of a quote in it. */
  newest: Bar;
  source: BarSource;
  unit: 'day' | 'month' | 'week';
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
 * Where to get daily bars, the best first: the most accurate, however far back another one goes.
 * FinMind only adjusts prices for those who pay, and has no index.
 */
export const getDailySources = (
  { type }: Pick<Instrument, 'type'>,
  isAdjusted: boolean,
  { broker, hasFinMind }: Keys,
): BarSource[] => {
  const brokers = broker ? [broker] : [];
  if (type === 'index') {
    return [...brokers, 'yahoo'];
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

/** Prices are rounded to a hundredth, the smallest step there is. */
export const isSamePrice = (a: number, b: number): boolean => Math.abs(a - b) < 0.005;

/**
 * The newest bar of a chart of a Taiwan stock that is live, by the day or longer, with the prices of
 * today in it. It is for showing alone. There is none unless the quote is of the session now running.
 * Adjusted bars also have to end on the price that the quote measures its change from: they do not
 * for as long as their source has not worked in what was paid out today.
 */
export const formLiveBar = (
  { high, last: close, low, open, prevClose, time, volume }: DayQuote,
  { instrument, isAdjusted, newest, source, unit }: QuotedSeries,
  now = Date.now(),
): Bar | undefined => {
  const today = getTradingDate(now, instrument);
  const isOfNow =
    getTradingDate(time, instrument) === today &&
    expectsPrices({ ...instrument, delayMinutes: 0 }, now);
  if (!isOfNow || !open || high === null || low === null) {
    return undefined;
  }
  if (isAdjusted && (prevClose === null || !isSamePrice(prevClose, newest.close))) {
    return undefined;
  }
  const day = { close, high, low, open, time: startOfPeriod(today, unit), volume: volume ?? 0 };
  if (newest.time < day.time) {
    return day;
  }
  if (newest.time > day.time || unit === 'day') {
    return undefined;
  }
  // A broker's week or month ends with yesterday, while Yahoo's has some of today in it.
  const added = source === 'yahoo' ? 0 : day.volume;
  return {
    ...newest,
    close,
    high: Math.max(newest.high, high),
    low: Math.min(newest.low, low),
    volume: newest.volume + added,
  };
};
