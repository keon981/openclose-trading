import { isIntraday, startOfPeriod } from '../market/bars.ts';
import { fetchBrokerHistory, fetchBrokerToday, type Broker } from '../market/brokers.ts';
import { getTradingDate } from '../market/sessions.ts';
import type { Bar, BarsQuery, Timeframe } from '../market/types.ts';
import { createCache } from './cache.ts';
import { readDayQuote } from './saved-bars.ts';

const DAY = 24 * 60 * 60_000;
const HISTORY_TTL = 10 * 60_000;
const LONGEST_SPAN = 360 * DAY;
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

/** Up to `countBack` bars that ended before a date, oldest first. Empty where the history starts. */
const fetchBefore = async (broker: Broker, query: BarsQuery, before: number): Promise<Bar[]> => {
  const { countBack, timeframe } = query;
  const earliest = isIntraday(timeframe) ? EARLIEST_MINUTE : EARLIEST_DAY;
  const days = (countBack / (BARS_A_DAY[timeframe] ?? 1)) * (isIntraday(timeframe) ? 1.5 : 1);
  let missing = days * DAY + HOLIDAY_SLACK;
  let to = before;
  let bars: Bar[] = [];
  while (to >= earliest && bars.length < countBack && (missing > 0 || bars.length === 0)) {
    const from = Math.max(earliest, to - Math.min(Math.max(missing, HOLIDAY_SLACK), LONGEST_SPAN));
    const older = await fetchBrokerHistory(broker, query, { from: toDate(from), to: toDate(to) });
    bars = [...older, ...bars];
    missing -= to - from;
    to = from - DAY;
  }
  return bars;
};

/** Brings the bar of this week or month up to the price of the day, which the history lacks. */
const addQuote = async (bars: Bar[], { instrument, timeframe }: BarsQuery): Promise<Bar[]> => {
  const quote = await readDayQuote(instrument.id);
  if (!quote?.open || quote.high === null || quote.low === null) {
    return bars;
  }
  const { high, last: close, low, open, volume } = quote;
  const unit = timeframe === '1M' ? 'month' : 'week';
  const time = startOfPeriod(getTradingDate(quote.time, instrument), unit);
  const newest = bars.at(-1);
  if (!newest || newest.time < time) {
    return [...bars, { close, high, low, open, time, volume: volume ?? 0 }];
  }
  return newest.time === time
    ? [
        ...bars.slice(0, -1),
        {
          ...newest,
          close,
          high: Math.max(newest.high, high),
          low: Math.min(newest.low, low),
        },
      ]
    : bars;
};

/** Bars of a Taiwan stock from a broker: within the day, or by the week or month. */
export const loadBrokerBars = async (broker: Broker, query: BarsQuery): Promise<Bar[]> => {
  const { before, countBack, instrument, isAdjusted, timeframe } = query;
  if (before !== undefined) {
    // The day of the bar asked about may have older ones.
    const end = isIntraday(timeframe) ? getTradingDate(before, instrument) : before - DAY;
    const bars = await fetchBefore(broker, query, end);
    return bars.filter(({ time }) => time < before).slice(-countBack);
  }

  const today = isIntraday(timeframe) ? await fetchBrokerToday(broker, query) : [];
  if (today.length >= countBack) {
    return today.slice(-countBack);
  }
  const end = today.length > 0 ? getTradingDate(today[0].time, instrument) - DAY : Date.now();
  const key = [broker.id, instrument.id, timeframe, isAdjusted, countBack, toDate(end)].join('|');
  const older = await rememberHistory(key, HISTORY_TTL, () => fetchBefore(broker, query, end));
  const bars = isIntraday(timeframe) ? [...older, ...today] : await addQuote(older, query);
  return bars.slice(-countBack);
};
