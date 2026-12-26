import type { ChartWidget } from '@tradecanvas/chart/widget';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { loadBacktestBars } from '../../chart/backtest-history.ts';
import { BacktestStore, type StrategyResult } from '../../chart/backtest-store.ts';

type LoadState = 'end' | 'error' | 'loaded' | 'loading';

const PAGE = 5000;

const makeResult = (barsBefore: number, others: Partial<StrategyResult> = {}): StrategyResult => ({
  backtest: { equity: [], maxDrawdown: 0, maxDrawdownPercent: 0, orders: [], trades: [] },
  bars: 10,
  barsBefore,
  capital: 1000,
  currency: 'USDT',
  firstOpen: 1,
  hasDividends: false,
  hasStart: true,
  instanceId: 'one',
  lastClose: 1,
  name: 'A strategy',
  symbol: 'BTCUSDT',
  timeframe: '1h',
  timeZone: 'UTC',
  ...others,
});

/** A chart with `count` bars on it and `older` more to page in, on which the period is always short. */
const makeWidget = (count: number, older: number, store: BacktestStore) => {
  const state = { count, isLoading: false, older, symbol: 'BTCUSDT' };
  let tell = (_state: LoadState): void => undefined;
  let tellSymbol = (): void => undefined;
  const loadMoreHistory = vi.fn<() => void>(() => {
    state.isLoading = true;
    tell('loading');
  });
  const chart = {
    getData: () => ({ length: state.count }),
    getSymbol: () => state.symbol,
    hasMoreHistory: () => state.older > 0,
    isLoadingHistory: () => state.isLoading,
    loadMoreHistory,
    on: (event: string, listener: (event: { payload: { state?: LoadState } }) => void) => {
      if (event === 'symbolChange') {
        tellSymbol = () => listener({ payload: {} });
      } else {
        tell = (next) => listener({ payload: { state: next } });
      }
    },
  };
  /** Ends the request on its way, as the chart does: the strategies are worked out before it is told. */
  const answer = (end: 'error' | 'loaded'): void => {
    state.isLoading = false;
    if (end === 'loaded') {
      const added = Math.min(PAGE, state.older);
      state.count += added;
      state.older -= added;
      store.publish(makeResult(0));
    }
    tell(end);
  };
  const widget = { getChart: () => chart, getTimeframe: () => '1h' } as unknown as ChartWidget;
  const changeSymbol = (symbol: string): void => {
    state.symbol = symbol;
    tellSymbol();
  };
  return { answer, changeSymbol, loadMoreHistory, state, widget };
};

const settle = (): Promise<void> => new Promise((resolve) => queueMicrotask(resolve));

describe('the older bars a backtest needs', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['clearTimeout', 'setTimeout'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should be loaded page after page until there are no more', async () => {
    const store = new BacktestStore();
    const { answer, loadMoreHistory, widget } = makeWidget(1000, 7000, store);
    loadBacktestBars(widget, store);
    expect(loadMoreHistory).not.toHaveBeenCalled();

    store.publish(makeResult(0));
    await settle();
    expect(loadMoreHistory).toHaveBeenCalledTimes(1);
    expect(store.getIsLoading()).toBe(true);
    // One at a time, whatever comes meanwhile.
    store.publish(makeResult(0));
    await settle();
    expect(loadMoreHistory).toHaveBeenCalledTimes(1);

    answer('loaded');
    await settle();
    expect(loadMoreHistory).toHaveBeenCalledTimes(2);
    answer('loaded');
    await settle();
    expect(loadMoreHistory).toHaveBeenCalledTimes(2);
    expect(store.getIsLoading()).toBe(false);
  });

  it('should stop at the most bars the chart is to hold', async () => {
    const store = new BacktestStore();
    const { answer, loadMoreHistory, state, widget } = makeWidget(1000, 100_000, store);
    loadBacktestBars(widget, store);
    store.publish(makeResult(0));
    for (let page = 0; page < 10; page += 1) {
      await settle();
      if (state.isLoading) {
        answer('loaded');
      }
    }
    expect(loadMoreHistory).toHaveBeenCalledTimes(4);
    expect(state.count).toBe(21_000);
  });

  it('should be left alone once the lines have enough before the period', async () => {
    const store = new BacktestStore();
    const { loadMoreHistory, widget } = makeWidget(3000, 7000, store);
    loadBacktestBars(widget, store);
    store.publish(makeResult(1000));
    await settle();
    expect(loadMoreHistory).not.toHaveBeenCalled();
    // One of several that is short of them is enough.
    store.publish(makeResult(999, { instanceId: 'two' }));
    await settle();
    expect(loadMoreHistory).toHaveBeenCalledTimes(1);
  });

  it('should not be asked for on what was worked out for another chart', async () => {
    const store = new BacktestStore();
    const { loadMoreHistory, state, widget } = makeWidget(1000, 7000, store);
    loadBacktestBars(widget, store);
    store.publish(makeResult(0, { timeframe: '1d' }));
    state.symbol = 'ETHUSDT';
    store.publish(makeResult(0, { instanceId: 'two' }));
    await settle();
    expect(loadMoreHistory).not.toHaveBeenCalled();
  });

  it('should be asked for again by themselves, some time after a failure', async () => {
    const store = new BacktestStore();
    const { answer, loadMoreHistory, widget } = makeWidget(1000, 7000, store);
    const stop = loadBacktestBars(widget, store);
    store.publish(makeResult(0));
    await settle();
    answer('error');
    await settle();
    expect(store.getIsLoading()).toBe(false);
    store.publish(makeResult(0));
    await settle();
    expect(loadMoreHistory).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(31_000);
    expect(loadMoreHistory).toHaveBeenCalledTimes(2);

    answer('error');
    await settle();
    stop();
    vi.advanceTimersByTime(31_000);
    store.publish(makeResult(0));
    await settle();
    expect(loadMoreHistory).toHaveBeenCalledTimes(2);
  });

  it('should not wait on the failure of the symbol before', async () => {
    const store = new BacktestStore();
    const { answer, changeSymbol, loadMoreHistory, widget } = makeWidget(1000, 7000, store);
    loadBacktestBars(widget, store);
    store.publish(makeResult(0));
    await settle();
    answer('error');
    changeSymbol('ETHUSDT');
    store.publish(makeResult(0, { symbol: 'ETHUSDT' }));
    await settle();
    expect(loadMoreHistory).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(31_000);
    expect(loadMoreHistory).toHaveBeenCalledTimes(2);
  });

  it('should not be asked for without a first day to reach', async () => {
    const store = new BacktestStore();
    const { loadMoreHistory, widget } = makeWidget(1000, 100_000, store);
    loadBacktestBars(widget, store);
    store.publish(makeResult(0, { hasStart: false }));
    await settle();
    expect(loadMoreHistory).not.toHaveBeenCalled();
  });

  it('should go on at once when the chart itself got a page after a failure', async () => {
    const store = new BacktestStore();
    const { answer, loadMoreHistory, widget } = makeWidget(1000, 12_000, store);
    loadBacktestBars(widget, store);
    store.publish(makeResult(0));
    await settle();
    answer('error');
    void widget.getChart().loadMoreHistory();
    answer('loaded');
    await settle();
    expect(loadMoreHistory).toHaveBeenCalledTimes(3);
  });
});
