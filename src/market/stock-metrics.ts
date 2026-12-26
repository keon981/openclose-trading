import { ta } from '@tradecanvas/chart';
import { startOfPeriod } from './bars.ts';
import { countStreak } from './chips.ts';
import { calculateKd } from './kd.ts';
import type { StockMetrics } from './screening.ts';

interface Holding {
  /** The last trading day of the week. */
  date: string;
  percent: number | null;
}

/** What the metrics of a stock are worked out from. Every list runs from the oldest on. */
export interface StockHistory {
  close: number[];
  /** Net shares bought on each trading day. */
  flows: Record<'dealer' | 'foreign' | 'trust', number[]>;
  /** Whether it traded on the newest day. If not, its prices end on the last day it did. */
  hasTraded: boolean;
  high: number[];
  /** Percent held by the holders of over 1,000 lots, week by week; null where the list lacks it. */
  holdings: Holding[];
  low: number[];
  /** Balances in lots, day by day; none for a stock that is not traded on margin. */
  margins: { margin: number; short: number }[];
  revenue: Pick<StockMetrics, 'revenueCumulative' | 'revenueMonth' | 'revenueYear'>;
  /** Of the last day it traded, in dollars. */
  turnover: number;
  valuation: Pick<StockMetrics, 'dividendYield' | 'pbRatio' | 'peRatio'>;
  /** In shares, on the days it traded. */
  volume: number[];
}

type Line = (number | null | undefined)[];

/** KD with the periods Taiwan's charts start with. */
const KD_PERIODS = { dSmoothing: 3, kSmoothing: 3, period: 9 };
const YEAR = 240;
const VOLUME_DAYS = 10;
const LOT = 1000;
const WEEK = 7 * 24 * 60 * 60_000;
const HUNDRED_MILLION = 100_000_000;

const round = (value: number | null | undefined): number | null =>
  value === null || value === undefined || !Number.isFinite(value)
    ? null
    : Math.round(value * 100) / 100;

const getPercentChange = (now: number | undefined, before: number | null | undefined) =>
  now === undefined || !before ? null : round((now / before - 1) * 100);

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);

/** 1 when `fast` went over `slow` on the last bar, -1 when it went under, and 0 otherwise. */
const getCross = (fast: Line, slow: Line): number | null => {
  if (fast.at(-2) === undefined || slow.at(-2) === undefined) {
    return null;
  }
  return Number(ta.crossover(fast, slow).at(-1)) - Number(ta.crossunder(fast, slow).at(-1));
};

/** For how many bars, up to a year, no close `beats` the last; 0 when the bar before does. */
const countRecord = (close: number[], beats: (other: number, last: number) => boolean): number => {
  const last = close[close.length - 1];
  const rival = close.slice(0, -1).findLastIndex((price) => beats(price, last));
  return Math.min(close.length - 2 - rival, YEAR);
};

const calculatePrices = (history: StockHistory) => {
  const { close, high, low } = history;
  const turnover = history.hasTraded ? history.turnover : 0;
  const volume = history.hasTraded ? history.volume : [...history.volume, 0];
  const price = close.at(-1);
  const getChange = (days: number): number | null =>
    getPercentChange(price, close.at(-1 - days) ?? null);
  const recent = volume.slice(-1 - VOLUME_DAYS, -1);
  const hasYear = close.length >= YEAR;
  const [atr] = ta.atr({ close, high, low }, 14).slice(-1);
  return {
    atr: price && atr ? round((atr / price) * 100) : null,
    change: getChange(1),
    change20: getChange(20),
    change240: getChange(240),
    change5: getChange(5),
    change60: getChange(60),
    close: round(price),
    newHigh: countRecord(close, (other, last) => other >= last),
    newLow: countRecord(close, (other, last) => other <= last),
    toHigh: hasYear ? getPercentChange(price, Math.max(...high.slice(-YEAR))) : null,
    toLow: hasYear ? getPercentChange(price, Math.min(...low.slice(-YEAR))) : null,
    turnover: round(turnover / HUNDRED_MILLION),
    volume: Math.round((volume.at(-1) ?? 0) / LOT),
    volumeRatio:
      recent.length === VOLUME_DAYS
        ? round((volume.at(-1) ?? 0) / (sum(recent) / VOLUME_DAYS))
        : null,
  };
};

const calculateTechnicals = ({ close, high, low }: StockHistory) => {
  const price = close.at(-1);
  const averages = {
    20: ta.sma(close, 20),
    240: ta.sma(close, 240),
    5: ta.sma(close, 5),
    60: ta.sma(close, 60),
  };
  const [fast, middle, slow] = [averages[5], averages[20], averages[60]].map((line) => line.at(-1));
  const { d, k } = calculateKd({ close, high, low }, KD_PERIODS);
  const { macd, signal } = ta.macd(close);
  const { lower, upper } = ta.bollinger(close);
  const [bottom, top] = [lower.at(-1), upper.at(-1)];

  let order: number | null = null;
  if (fast && middle && slow) {
    order = Number(fast > middle && middle > slow) - Number(fast < middle && middle < slow);
  }
  return {
    averages: order,
    averagesCross: getCross(averages[5], averages[20]),
    bias20: getPercentChange(price, middle),
    bias240: getPercentChange(price, averages[240].at(-1)),
    bias5: getPercentChange(price, fast),
    bias60: getPercentChange(price, slow),
    bollinger:
      price && top && bottom && top > bottom
        ? round(((price - bottom) / (top - bottom)) * 100)
        : null,
    d: round(d.at(-1)),
    k: round(k.at(-1)),
    kdCross: getCross(k, d),
    macdCross: getCross(macd, signal),
    rsi: round(ta.rsi(close, 14).at(-1)),
  };
};

/** What the last week changed; null unless the list before is of the week right before. */
const getWeekChange = (holdings: Holding[]): number | null => {
  const [before, last] = holdings.slice(-2);
  if (typeof before?.percent !== 'number' || typeof last?.percent !== 'number') {
    return null;
  }
  const [from, to] = [before, last].map(({ date }) => startOfPeriod(Date.parse(date), 'week'));
  return to - from === WEEK ? round(last.percent - before.percent) : null;
};

const calculateChips = ({ flows, holdings, margins }: StockHistory) => {
  const getNet = (investor: keyof StockHistory['flows'], days: number): number | null =>
    flows[investor].length > 0 ? Math.round(sum(flows[investor].slice(-days)) / LOT) : null;
  const balance = margins.at(-1);
  return {
    bigHolders: round(holdings.at(-1)?.percent),
    bigHoldersChange: getWeekChange(holdings),
    dealer: getNet('dealer', 1),
    dealer5: getNet('dealer', 5),
    foreign: getNet('foreign', 1),
    foreign20: getNet('foreign', 20),
    foreign5: getNet('foreign', 5),
    foreignStreak: flows.foreign.length > 0 ? countStreak(flows.foreign) : null,
    marginChange5: getPercentChange(balance?.margin, margins.at(-6)?.margin),
    shortRatio: balance?.margin ? round((balance.short / balance.margin) * 100) : null,
    trust: getNet('trust', 1),
    trust20: getNet('trust', 20),
    trust5: getNet('trust', 5),
    trustStreak: flows.trust.length > 0 ? countStreak(flows.trust) : null,
  };
};

export const calculateMetrics = (history: StockHistory): StockMetrics => ({
  ...calculatePrices(history),
  ...calculateTechnicals(history),
  ...calculateChips(history),
  ...history.valuation,
  ...history.revenue,
});
