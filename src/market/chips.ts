import { startOfPeriod } from './bars.ts';
import type { HolderDistribution } from './fundamentals.ts';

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

/** How many days in a row it was bought, or sold as a negative number, up to the last. */
export const countStreak = (nets: number[]): number => {
  const sign = Math.sign(nets.at(-1) ?? 0);
  const start = nets.findLastIndex((net) => Math.sign(net) !== sign);
  return sign * (nets.length - 1 - start);
};

/** The holders of a size of holding, at the end of the newest week. */
export interface HolderGroup {
  /** Of the percentage since the week before, in points; null without that week. */
  change: number | null;
  holders: number;
  label: string;
  /** Of the shares. */
  percent: number;
}

/** The custodian's 15 sizes of holding in fewer steps, each from one of its levels to another. */
const HOLDING_SIZES = [
  { from: 0, label: '10 張以下', to: 3 },
  { from: 3, label: '10 至 100 張', to: 9 },
  { from: 9, label: '100 至 400 張', to: 11 },
  { from: 11, label: '400 至 1,000 張', to: 14 },
  { from: 14, label: '超過 1,000 張', to: 15 },
];

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);

const roundPercent = (value: number): number => Math.round(value * 100) / 100;

/** `weeks` run from the oldest on. */
export const groupHolders = (weeks: HolderDistribution[]): HolderGroup[] => {
  const [newest, before] = weeks.toReversed() as (HolderDistribution | undefined)[];
  return newest
    ? HOLDING_SIZES.map(({ from, label, to }) => {
        const percent = sum(newest.percents.slice(from, to));
        return {
          change: before ? roundPercent(percent - sum(before.percents.slice(from, to))) : null,
          holders: sum(newest.holders.slice(from, to)),
          label,
          percent: roundPercent(percent),
        };
      })
    : [];
};
