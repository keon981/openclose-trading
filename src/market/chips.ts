import type { HolderDistribution } from './fundamentals.ts';
import { isTaiwanSecurityType, type Instrument } from './types.ts';

/** A trading day of a Taiwan stock's chips, in lots of 1,000 shares. */
export interface ChipDay {
  date: string;
  /** Null, as those of the other two, for a day before the reports of them begin. */
  dealer: number | null;
  foreign: number | null;
  /** Null for a day the margin report leaves it out of. */
  margin: number | null;
  short: number | null;
  trust: number | null;
}

/** A day the trades of the institutions are known of. */
export type FlowDay = ChipDay & Record<'dealer' | 'foreign' | 'trust', number>;

export const hasFlows = (day: ChipDay): day is FlowDay => day.foreign !== null;

/** Whether the exchanges report who trades it. */
export const hasChips = ({ market, type }: Pick<Instrument, 'market' | 'type'>): boolean =>
  market === 'tw' && isTaiwanSecurityType(type);

export type ChipInvestor = 'dealer' | 'foreign' | 'total' | 'trust';

/** Whose trades the exchanges report, and the three together. */
export const CHIP_INVESTORS: { id: ChipInvestor; name: string }[] = [
  { id: 'foreign', name: '外資' },
  { id: 'trust', name: '投信' },
  { id: 'dealer', name: '自營商' },
  { id: 'total', name: '三大法人' },
];

export const findInvestor = (name: unknown): ChipInvestor =>
  CHIP_INVESTORS.find((investor) => investor.name === name)?.id ?? 'total';

/** The lots an investor bought in a day, less those it sold. */
export const getNet = (day: FlowDay, investor: ChipInvestor): number =>
  investor === 'total' ? day.dealer + day.foreign + day.trust : day[investor];

/** How many days in a row it was bought, or sold as a negative number, up to each of the days. */
export const listStreaks = (nets: number[]): number[] => {
  let streak = 0;
  return nets.map((net) => {
    const sign = Math.sign(net);
    streak = sign === Math.sign(streak) ? streak + sign : sign;
    return streak;
  });
};

/** The streak that lasts up to the last day. */
export const countStreak = (nets: number[]): number => listStreaks(nets).at(-1) ?? 0;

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
