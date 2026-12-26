import type { Backtest, EquityPoint, Trade } from './backtest.ts';

/** What the closed trades came to. A figure with nothing to be worked out from is null. */
export interface TradeSummary {
  averageBars: number | null;
  averageLoss: number | null;
  averageProfit: number | null;
  averageWin: number | null;
  costs: number;
  count: number;
  grossLoss: number;
  grossProfit: number;
  largestLoss: number | null;
  largestWin: number | null;
  losses: number;
  netProfit: number;
  /** The gross profit over the gross loss. */
  profitFactor: number | null;
  /** In percent. */
  winRate: number | null;
  wins: number;
}

/** How the account did. The rates are in percent. */
export interface AccountSummary {
  /** Of the closed trades, over the whole period. */
  annualReturn: number | null;
  /** From the first open of the period to its last close. */
  buyAndHold: number | null;
  /** Of the trade still open, as of the last close. */
  openProfit: number;
  sharpe: number | null;
  sortino: number | null;
  /** What the closed trades came to, of the capital. */
  totalReturn: number | null;
}

const DAY = 24 * 60 * 60_000;
const YEAR = 365.25 * DAY;
/** TradingView's: 2% a year. */
const RISK_FREE_MONTH = 0.02 / 12;

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);

const average = (values: number[]): number | null =>
  values.length > 0 ? sum(values) / values.length : null;

export const summarizeTrades = (trades: readonly Trade[]): TradeSummary => {
  const closed = trades.filter(({ exit }) => exit !== null);
  const profits = closed.map(({ profit }) => profit);
  const wins = profits.filter((profit) => profit > 0);
  const losses = profits.filter((profit) => profit < 0);
  const grossProfit = sum(wins);
  const grossLoss = Math.abs(sum(losses));
  return {
    averageBars: average(closed.map(({ entry, exit }) => (exit ? exit.bar - entry.bar : 0))),
    averageLoss: average(losses),
    averageProfit: average(profits),
    averageWin: average(wins),
    costs: sum(closed.map(({ costs }) => costs)),
    count: closed.length,
    grossLoss,
    grossProfit,
    largestLoss: losses.length > 0 ? losses.reduce((least, loss) => Math.min(least, loss)) : null,
    largestWin: wins.length > 0 ? wins.reduce((most, win) => Math.max(most, win)) : null,
    losses: losses.length,
    netProfit: sum(profits),
    profitFactor: grossLoss > 0 ? grossProfit / grossLoss : null,
    winRate: closed.length > 0 ? (wins.length / closed.length) * 100 : null,
    wins: wins.length,
  };
};

/** What the account made in each month, from its worth at the end of the one before. */
const getMonthlyReturns = (equity: readonly EquityPoint[]): number[] => {
  const ends = new Map<string, number>();
  for (const { equity: worth, time } of equity) {
    ends.set(new Date(time).toISOString().slice(0, 7), worth);
  }
  let before = equity[0]?.equity ?? 0;
  return [...ends.values()].map((worth) => {
    const change = before > 0 ? worth / before - 1 : 0;
    before = worth;
    return change;
  });
};

/** The monthly return above the risk-free one, over how far the months were from `target`. */
const getRatio = (returns: number[], deviations: number[]): number | null => {
  const mean = average(returns);
  const deviation = Math.sqrt(average(deviations.map((value) => value ** 2)) ?? 0);
  return returns.length > 1 && mean !== null && deviation > 0
    ? (mean - RISK_FREE_MONTH) / deviation
    : null;
};

/**
 * The account by TradingView's formulas. As there, the returns are of the closed trades, and what is
 * still open is told apart. The ratios are from the first entry on.
 */
export const summarizeAccount = (
  { equity, trades }: Backtest,
  { capital, firstOpen, lastClose }: { capital: number; firstOpen: number; lastClose: number },
): AccountSummary => {
  const first = trades.at(0);
  const last = equity.at(-1);
  if (!first || !last) {
    return {
      annualReturn: null,
      buyAndHold: null,
      openProfit: 0,
      sharpe: null,
      sortino: null,
      totalReturn: capital > 0 ? 0 : null,
    };
  }
  const traded = equity.slice(Math.max(0, first.entry.bar - 1));
  const returns = getMonthlyReturns(traded);
  const mean = average(returns) ?? 0;
  const years = (last.time - equity[0].time) / YEAR;
  const gain = capital > 0 ? summarizeTrades(trades).netProfit / capital : null;
  return {
    annualReturn:
      gain !== null && years > 0 ? (Math.max(0, 1 + gain) ** (1 / years) - 1) * 100 : null,
    buyAndHold: firstOpen > 0 ? (lastClose / firstOpen - 1) * 100 : null,
    openProfit: trades.at(-1)?.exit === null ? (trades.at(-1)?.profit ?? 0) : 0,
    sharpe: getRatio(
      returns,
      returns.map((value) => value - mean),
    ),
    sortino: getRatio(
      returns,
      returns.map((value) => Math.min(0, value - RISK_FREE_MONTH)),
    ),
    totalReturn: gain === null ? null : gain * 100,
  };
};
