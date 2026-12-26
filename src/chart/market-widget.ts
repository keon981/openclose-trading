import type { Chart, IndicatorParamValues, Theme } from '@tradecanvas/chart';
import { ChartWidget, type WatchlistList } from '@tradecanvas/chart/widget';
import { registerWidgetLocales } from '@tradecanvas/chart/widget/locales';
import type { Quote } from '../fate/views.ts';
import { isIntraday } from '../market/bars.ts';
import { isNewestBarComplete } from '../market/sessions.ts';
import { TIMEFRAMES, type Timeframe } from '../market/types.ts';
import type { StoredLayoutSummary } from '../rpc/personal-data.ts';
import { addAdjustmentSwitch } from './adjustment-switch.ts';
import { loadBacktestBars } from './backtest-history.ts';
import type { BacktestStore } from './backtest-store.ts';
import { addBacktestTab } from './backtest-tab.ts';
import type { ChartContext } from './chart-context.ts';
import { readNotes, writeNotes } from './chart-notes.ts';
import { createChipIndicators } from './chip-indicators.ts';
import { createDataFeed, type LiveState, type MarketFeed } from './data-feed.ts';
import { syncEvents } from './event-marks.ts';
import { followInstrument } from './follow-instrument.ts';
import { kdIndicator } from './kd-indicator.ts';
import { fetchNotes, layoutStorage, saveNotes } from './layout-storage.ts';
import { addLiveSwitch } from './live-switch.ts';
import { maIndicator } from './ma-indicator.ts';
import { getMarketConfig } from './market-rules.ts';
import { createPositionIndicator } from './position-indicator.ts';
import { fixReplayBar } from './replay-bar.ts';
import { createSnrIndicator } from './snr-indicator.ts';
import { addSourceStatus } from './source-status.ts';
import { STRATEGIES } from './strategies.ts';
import { createStrategy } from './strategy-indicator.ts';
import { DARK_CHART_THEME, isDarkTheme, LIGHT_CHART_THEME } from './theme.ts';

interface MarketWidgetOptions {
  activeList?: string;
  backtests: BacktestStore;
  lastLayout?: StoredLayoutSummary;
  lists: WatchlistList[];
  onListsChange: (lists: WatchlistList[], activeList: string) => void;
  onLiveToggle: () => void;
  onSymbolChange: (symbol: string) => void;
  onThemeChange: (theme: Theme) => void;
  symbol: string;
  theme: Theme;
}

export interface MarketWidget {
  addIndicator: (id: string, params?: IndicatorParamValues) => void;
  /** Adds to the open list. */
  addToWatchlist: (symbol: string) => void;
  destroy: () => void;
  /** Opens the settings of a strategy's backtest. */
  openBacktestSettings: (instanceId: string) => void;
  openSymbol: (symbol: string) => void;
  /** Tells the chart that the server is out of reach. */
  reportOutage: () => void;
  /** Shows whether the stocks of Taiwan are live. */
  setLive: (state: LiveState) => void;
  /** Scrolls the chart to a time. */
  showTime: (time: number) => void;
  showQuote: (quote: Quote) => void;
}

const DEFAULT_LAYOUT_NAME = '預設';
const DEFAULT_TIMEFRAME: Timeframe = '1d';
/** A long EMA is off by up to 1% with half as many bars before it. */
const BARS_AT_ONCE = 1000;
/** As many as the server gives: a page takes it about as long whatever its size. */
const OLDER_BARS_AT_ONCE = 5000;
const NOTES_DELAY = 500;
/** Where the chart keeps its side panel's width; its own default has no room for names. */
const PANEL_WIDTH_KEY = 'tcw:dockWidth';

/** Keeps the drawings and alerts of the symbol on the chart: another symbol brings its own. */
const syncNotes = (chart: Chart, symbol: string): void => {
  let shown: string | null = null;
  let turn = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const readState = (): object => {
    // The state names its theme, and loading that name would undo the market's colours.
    const { theme: _theme, ...state } = JSON.parse(chart.saveState() ?? '{}');
    return state;
  };

  const store = (): void => {
    clearTimeout(timer);
    timer = undefined;
    if (shown) {
      saveNotes(shown, readNotes(readState())).catch((error: unknown) =>
        console.error('Drawings and alerts were not saved:', error),
      );
    }
  };

  const show = async (next: string): Promise<void> => {
    if (timer) {
      store();
    }
    shown = null;
    turn += 1;
    const asked = turn;
    chart.setDrawings([]);
    chart.clearAlerts();
    const notes = await fetchNotes(next);
    if (asked === turn) {
      chart.loadState(JSON.stringify(writeNotes(readState(), notes)));
      shown = next;
    }
  };

  const start = (next: string): void => {
    show(next).catch((error: unknown) => console.error(`Drawings of ${next} failed:`, error));
  };

  const storeSoon = (): void => {
    if (shown) {
      clearTimeout(timer);
      timer = setTimeout(store, NOTES_DELAY);
    }
  };

  chart.on('stateChange', storeSoon);
  // An alert going off is no change of state to the chart, and would go off again after a reload.
  chart.on('alertTriggered', storeSoon);
  chart.on('symbolChange', ({ payload }) => start(payload.symbol));
  start(symbol);
};

/**
 * Applies the market's rules to whichever symbol is on the chart, and returns what brings the
 * day's limits and state up to date with its latest quote.
 */
const syncMarketRules = (
  chart: Chart,
  feed: MarketFeed,
  quotes: Map<string, Quote>,
  symbol: string,
): ((symbol: string) => void) => {
  const showDay = (current: string): void => {
    const quote = quotes.get(current);
    if (quote?.prevClose) {
      chart.setPriceLimits(quote.prevClose);
    }
    chart.setSessionPhase(quote?.isMarketClosed ? 'closed' : null);
  };
  followInstrument(chart, feed, symbol, (instrument) => {
    chart.setMarket(getMarketConfig(instrument));
    chart.setSymbolName(instrument.name);
    showDay(instrument.id);
  });
  return showDay;
};

/**
 * Colours the last price by its move from the bar before. The chart itself measures it from the
 * price at load, so a stock that closed lower would show as risen.
 */
const colorLastPrice = (chart: Chart): void => {
  const last = chart.getData().at(-1);
  if (last) {
    chart.appendBar(last);
  }
};

/** Registers a dark and a light theme in the market's colours and tells which one is picked. */
const syncTheme = (
  widget: ChartWidget,
  theme: Theme,
  onThemeChange: (theme: Theme) => void,
): void => {
  widget.setTheme(theme);
  const chart = widget.getChart();
  chart.on('themeChange', () =>
    onThemeChange(isDarkTheme(chart.getTheme()) ? DARK_CHART_THEME : LIGHT_CHART_THEME),
  );
};

export const createMarketWidget = (
  container: HTMLElement,
  {
    activeList,
    backtests,
    lastLayout,
    lists,
    onListsChange,
    onLiveToggle,
    onSymbolChange,
    onThemeChange,
    symbol,
    theme,
  }: MarketWidgetOptions,
): MarketWidget => {
  registerWidgetLocales();
  if (!localStorage.getItem(PANEL_WIDTH_KEY)) {
    localStorage.setItem(PANEL_WIDTH_KEY, '320');
  }
  const feed = createDataFeed();
  const quotes = new Map<string, Quote>();
  let hasDaysOnly = false;
  const keepToDays = (): void => {
    if (hasDaysOnly && isIntraday(widget.getTimeframe())) {
      widget.toast('台灣期貨只有日線以上的 K 線');
      void widget.setTimeframe('1d');
    }
  };
  const context: ChartContext = {
    hasMadeUpBars: () => !widget.getChart().isTimeAligned(),
    isLastBarClosed: (bar, { exchangeTimeZone = 'UTC', interval, symbol: shown }) => {
      const quote = quotes.get(shown?.symbol ?? '');
      return isNewestBarComplete(bar, {
        calendar: { timeZone: exchangeTimeZone, type: shown?.type },
        // A night of Taiwan's futures closes before the day it counts towards has begun.
        isMarketClosed: quote?.isMarketClosed === true && (quote.time ?? 0) >= bar.time,
        quotedAt: quote?.time,
        timeframe: interval,
      });
    },
  };

  const widget: ChartWidget = new ChartWidget(container, {
    chartOptions: {
      // It counts by the clock, which is wrong for delayed prices and for days that end at the close.
      features: { barCountdown: false },
      numberLocale: 'zh-TW',
      timeZone: 'exchange',
    },
    feed,
    // Quotes are only pushed when they move, so a quiet market is not a broken feed.
    feedQuietAfter: 0,
    historyLimit: BARS_AT_ONCE,
    historyPageSize: OLDER_BARS_AT_ONCE,
    layouts: { openLast: true, storage: layoutStorage },
    locale: 'zh-Hant',
    onReady: (_chart, ready) => {
      ready.openPanel('watchlist');
      if (!lastLayout) {
        void ready.getLayoutSession()?.saveAs(DEFAULT_LAYOUT_NAME);
      }
    },
    onSymbolChange,
    // The chart's own event comes too late: a second change in the middle of the first leaves it empty.
    onTimeframeChange: keepToDays,
    persistSettings: true,
    plugins: [
      maIndicator,
      kdIndicator,
      createSnrIndicator(context),
      ...createChipIndicators(),
      createPositionIndicator(),
      ...STRATEGIES.map((strategy) => createStrategy(strategy, backtests, context)),
    ].map((plugin) => ({ kind: 'indicator', plugin })),
    symbol,
    theme: isDarkTheme(theme) ? LIGHT_CHART_THEME : DARK_CHART_THEME,
    timeframe: TIMEFRAMES.find((item) => item === lastLayout?.timeframe) ?? DEFAULT_TIMEFRAME,
    timeframes: [...TIMEFRAMES],
    trading: false,
    watchlist: { activeList, lists, onChange: onListsChange, quotes: false },
  });
  const chart = widget.getChart();
  fixReplayBar(widget);
  syncTheme(widget, theme, onThemeChange);
  syncNotes(chart, symbol);
  const showDay = syncMarketRules(chart, feed, quotes, symbol);
  syncEvents(widget, feed, symbol);
  addAdjustmentSwitch(widget, feed, symbol);
  const setLive = addLiveSwitch(widget, feed, symbol, onLiveToggle);
  addSourceStatus(widget, feed, symbol);
  const openOnBacktest = addBacktestTab(container);
  const stopLoading = loadBacktestBars(widget, backtests);
  followInstrument(chart, feed, symbol, ({ market }) => {
    hasDaysOnly = market === 'taifex';
    keepToDays();
  });
  chart.on('dataUpdate', ({ payload }) => {
    if (payload.kind === 'bars') {
      colorLastPrice(chart);
    }
  });

  return {
    addIndicator: (id, params) => chart.addIndicator(id, params),
    addToWatchlist: (added) => widget.addToWatchlist(added),
    destroy() {
      stopLoading();
      widget.destroy();
    },
    openBacktestSettings(instanceId) {
      openOnBacktest();
      // The widget opens them from its legend alone.
      const row = container.querySelector(`[data-instance="${CSS.escape(instanceId)}"]`);
      row?.querySelector<HTMLButtonElement>('[data-act="settings"]')?.click();
    },
    openSymbol: (opened) => void widget.setSymbol(opened),
    reportOutage: () => feed.reportOutage(),
    setLive,
    showTime: (time) => void chart.goToTime(time),
    showQuote(quote) {
      const { change, changePercent, high, id, last, low, open, prevClose, time, volume } = quote;
      if (last === null) {
        return;
      }
      quotes.set(id, quote);
      widget.setQuotes([
        {
          change: change ?? undefined,
          changePercent: changePercent ?? undefined,
          high: high ?? undefined,
          last,
          low: low ?? undefined,
          open: open ?? undefined,
          prevClose: prevClose ?? undefined,
          symbol: id,
          time: time ?? undefined,
          volume: volume ?? undefined,
        },
      ]);
      if (time !== null) {
        void feed
          .showQuote(id, { high, last, low, open, prevClose, time, volume })
          .then(() => id === chart.getSymbol() && colorLastPrice(chart));
      }
      if (id === chart.getSymbol()) {
        showDay(id);
      }
    },
  };
};
