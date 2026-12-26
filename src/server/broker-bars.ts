import { isIntraday, mergeBars, startOfPeriod } from '../market/bars.ts';
import { fetchBrokerHistory, fetchBrokerToday, type Broker } from '../market/brokers.ts';
import { getTradingDate } from '../market/sessions.ts';
import type { Bar, BarsQuery, Timeframe } from '../market/types.ts';
import { createCache } from './cache.ts';

const DAY = 24 * 60 * 60_000;
const HISTORY_TTL = 10 * 60_000;
const LONGEST_SPAN = 360 * DAY;
const LONGEST_PERIOD = { month: 31 * DAY, week: 7 * DAY };
const HOLIDAY_SLACK = 14 * DAY;
const EARLIEST_DAY = Date.UTC(2010, 0, 1);
const EARLIEST_MINUTE = Date.UTC(2023, 4, 23);
/** How many bars a trading day has, or how many days a bar covers. */
const BARS_A_DAY: Partial<Record<Timeframe, number>> = {
  '15m': 18,
  '1M': 1 / 31,
  '1h': 5,
  '1m': 266,
  '1w': 1 / 7,
  '30m': 9,
  '5m': 54,
};

const rememberHistory = createCache<Bar[]>(200);

const toDate = (time: number): string => new Date(time).toISOString().slice(0, 10);

/**
 * The first day to ask for in a request that reaches back to `from` or so: a week or a month is
 * never split between two, as each would answer with a bar of its part.
 */
const alignStart = (from: number, to: number, timeframe: Timeframe): number => {
  if (isIntraday(timeframe)) {
    return from;
  }
  const unit = timeframe === '1M' ? 'month' : 'week';
  const start = startOfPeriod(from, unit);
  return to - start > LONGEST_SPAN ? startOfPeriod(start + LONGEST_PERIOD[unit], unit) : start;
};

/** Up to `countBack` bars that ended before a date, oldest first. Empty where the history starts. */
const fetchBefore = async (broker: Broker, query: BarsQuery, before: number): Promise<Bar[]> => {
  const { countBack, timeframe } = query;
  const earliest = isIntraday(timeframe) ? EARLIEST_MINUTE : EARLIEST_DAY;
  const days = (countBack / (BARS_A_DAY[timeframe] ?? 1)) * (isIntraday(timeframe) ? 1.5 : 1);
  let missing = days * DAY + HOLIDAY_SLACK;
  let to = before;
  let bars: Bar[] = [];
  while (to >= earliest && bars.length < countBack && (missing > 0 || bars.length === 0)) {
    const span = Math.min(Math.max(missing, HOLIDAY_SLACK), LONGEST_SPAN);
    const from = Math.max(earliest, alignStart(to - span, to, timeframe));
    const older = await fetchBrokerHistory(broker, query, { from: toDate(from), to: toDate(to) });
    bars = mergeBars([...older, ...bars]);
    missing -= to - from;
    to = from - DAY;
  }
  return bars;
};

/** Bars of a Taiwan stock from a broker: within the day, or by the week or month. */
export const loadBrokerBars = async (broker: Broker, query: BarsQuery): Promise<Bar[]> => {
  const { before = Infinity, countBack, instrument, isAdjusted, timeframe } = query;
  const isLatest = before === Infinity;
  const hasToday =
    isIntraday(timeframe) &&
    (isLatest || getTradingDate(before, instrument) === getTradingDate(Date.now(), instrument));
  const newest = hasToday ? await fetchBrokerToday(broker, query) : [];
  const today = newest.filter(({ time }) => time < before);
  if (today.length >= countBack) {
    return today.slice(-countBack);
  }

  let end = Date.now();
  if (newest.length > 0) {
    end = getTradingDate(newest[0].time, instrument) - DAY;
  } else if (!isLatest) {
    // The day of the bar asked about may have older ones.
    end = isIntraday(timeframe) ? getTradingDate(before, instrument) : before - DAY;
  }
  const key = [broker.id, instrument.id, timeframe, isAdjusted, countBack, toDate(end)].join('|');
  const older = await rememberHistory(key, HISTORY_TTL, () => fetchBefore(broker, query, end));
  return [...older, ...today].filter(({ time }) => time < before).slice(-countBack);
};
