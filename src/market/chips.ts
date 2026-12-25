import { startOfPeriod } from './bars.ts';

/** A day of a Taiwan stock's chips, in lots of 1,000 shares; null where a report has no row for it. */
export interface ChipDay {
  date: string;
  dealer: number | null;
  foreign: number | null;
  margin: number | null;
  short: number | null;
  trust: number | null;
}

/** The days each bar covers, by the time of the bar; an intraday bar is looked up by its date. */
export const groupChipDays = (days: ChipDay[], timeframe?: string): Map<number, ChipDay[]> => {
  const unit = timeframe === '1M' ? 'month' : timeframe === '1w' ? 'week' : 'day';
  return Map.groupBy(days, ({ date }) => startOfPeriod(Date.parse(date), unit));
};
