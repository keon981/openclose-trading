import type { Bar } from './types.ts';

export interface TradingPeriod {
  end: number;
  start: number;
}

/** A longer period covers the whole day, as a futures contract's does, and has no closing print. */
const LONGEST_SESSION = 12 * 3_600_000;

/**
 * Moves a bar stamped off its source's grid back to the start of the interval it belongs to: the
 * price of the moment, or the closing print stamped at the end of the session.
 */
export const alignToSession = (
  time: number,
  intervalMs: number,
  periods: TradingPeriod[],
): number => {
  const period = periods.findLast(({ start }) => start <= time);
  if (!period) {
    return Math.floor(time / intervalMs) * intervalMs;
  }
  const isClosingPrint = time >= period.end && period.end - period.start < LONGEST_SESSION;
  const moment = isClosingPrint ? period.end - 1 : time;
  return period.start + Math.floor((moment - period.start) / intervalMs) * intervalMs;
};

/** The start (00:00 UTC) of the week, from Monday, or the month a date belongs to. */
export const startOfPeriod = (date: number, unit: 'day' | 'month' | 'week'): number => {
  const day = new Date(date);
  if (unit === 'month') {
    return Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1);
  }
  const daysBack = unit === 'week' ? (day.getUTCDay() + 6) % 7 : 0;
  return Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() - daysBack);
};

/** Whether a chart's bars are shorter than a day. */
export const isIntraday = (timeframe = ''): boolean => /[mh]$/.test(timeframe);

/**
 * What is known day by day, under the time of the bar that covers it. The bars of an intraday
 * chart are looked up by their date.
 */
export const groupDays = <Day extends { date: string }>(
  days: Day[],
  timeframe?: string,
): Map<number, Day[]> => {
  const unit = timeframe === '1M' ? 'month' : timeframe === '1w' ? 'week' : 'day';
  return Map.groupBy(days, ({ date }) => startOfPeriod(Date.parse(date), unit));
};

/** Joins bars that share a time into one, in time order. */
export const mergeBars = (bars: Bar[]): Bar[] => {
  const merged: Bar[] = [];
  for (const bar of bars) {
    const previous = merged.at(-1);
    if (previous?.time === bar.time) {
      previous.close = bar.close;
      previous.high = Math.max(previous.high, bar.high);
      previous.low = Math.min(previous.low, bar.low);
      previous.volume += bar.volume;
    } else {
      merged.push({ ...bar });
    }
  }
  return merged;
};
