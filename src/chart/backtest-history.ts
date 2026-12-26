import type { ChartWidget } from '@tradecanvas/chart/widget';
import type { BacktestStore } from './backtest-store.ts';

/** A long EMA is off by up to 1% with half as many bars before it. */
const WARM_UP_BARS = 1000;
const MOST_BARS = 20_000;
const RETRY_DELAY = 30_000;

/**
 * Loads older bars, up to a limit, for as long as a strategy on the chart is short of its period's
 * and of those before it that its lines settle on. One without a first day is short of none. Returns what stops it.
 */
export const loadBacktestBars = (widget: ChartWidget, backtests: BacktestStore): (() => void) => {
  const chart = widget.getChart();
  let retry: ReturnType<typeof setTimeout> | undefined;

  const isShort = (): boolean =>
    chart.getData().length < MOST_BARS &&
    [...backtests.getSnapshot().values()].some(
      ({ barsBefore, hasStart, symbol, timeframe }) =>
        hasStart &&
        barsBefore < WARM_UP_BARS &&
        symbol === chart.getSymbol() &&
        timeframe === widget.getTimeframe(),
    );

  const load = (): void => {
    if (!retry && isShort() && chart.hasMoreHistory() && !chart.isLoadingHistory()) {
      void chart.loadMoreHistory();
    }
  };

  /** By itself: with the market closed, no new results come to load on. */
  const tryAgain = (): void => {
    retry = undefined;
    load();
  };

  chart.on('historyLoad', ({ payload: { state } }) => {
    clearTimeout(retry);
    retry = state === 'error' ? setTimeout(tryAgain, RETRY_DELAY) : undefined;
    backtests.setLoading(state === 'loading');
  });
  // What failed was of the symbol before.
  chart.on('symbolChange', () => {
    clearTimeout(retry);
    retry = undefined;
  });
  // The results come while the chart is still working out the rest.
  const unsubscribe = backtests.subscribe(() => queueMicrotask(load));
  return () => {
    clearTimeout(retry);
    unsubscribe();
  };
};
