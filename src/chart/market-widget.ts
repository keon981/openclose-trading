import type { Chart } from '@tradecanvas/chart';
import { ChartWidget, type WatchlistList } from '@tradecanvas/chart/widget';
import { registerWidgetLocales } from '@tradecanvas/chart/widget/locales';
import type { Quote } from '../fate/views.ts';
import { isNewestBarComplete } from '../market/sessions.ts';
import { TIMEFRAMES, type Timeframe } from '../market/types.ts';
import type { StoredLayoutSummary } from '../rpc/personal-data.ts';
import { readNotes, writeNotes } from './chart-notes.ts';
import { createDataFeed, type MarketFeed } from './data-feed.ts';
import { kdIndicator } from './kd-indicator.ts';
import { fetchNotes, layoutStorage, saveNotes } from './layout-storage.ts';
import { maIndicator } from './ma-indicator.ts';
import { getMarketConfig } from './market-rules.ts';
import { createSnrIndicator } from './snr-indicator.ts';
import { DARK_CHART_THEME, LIGHT_CHART_THEME } from './theme.ts';

interface MarketWidgetOptions {
  activeList?: string;
  lastLayout?: StoredLayoutSummary;
  lists: WatchlistList[];
  onListsChange: (lists: WatchlistList[], activeList: string) => void;
  onSymbolChange: (symbol: string) => void;
  symbol: string;
}

export interface MarketWidget {
  destroy: () => void;
  /** Tells the chart that the server is out of reach. */
  reportOutage: () => void;
  showQuote: (quote: Quote) => void;
}

const DEFAULT_LAYOUT_NAME = '預設';
const DEFAULT_TIMEFRAME: Timeframe = '1d';
const NOTES_DELAY = 500;
/** Where the chart keeps its side panel's width; its own default has no room for names. */
const PANEL_WIDTH_KEY = 'tcw:dockWidth';
const THEME_KEY = 'market-watch:theme';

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
  const apply = async (next: string): Promise<void> => {
    const instrument = await feed.findInstrument(next);
    if (instrument && chart.getSymbol() === next) {
      chart.setMarket(getMarketConfig(instrument));
      chart.setSymbolName(instrument.name);
      showDay(next);
    }
  };
  const start = (next: string): void => {
    apply(next).catch((error: unknown) => console.error(`Rules of ${next} failed:`, error));
  };

  chart.on('symbolChange', ({ payload }) => start(payload.symbol));
  start(symbol);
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

/** Registers a dark and a light theme in the market's colours and remembers the one in use. */
const syncTheme = (widget: ChartWidget, isLight: boolean): void => {
  widget.setTheme(isLight ? LIGHT_CHART_THEME : DARK_CHART_THEME);
  const chart = widget.getChart();
  chart.on('themeChange', () => {
    const isNowLight = chart.getTheme().background === LIGHT_CHART_THEME.background;
    localStorage.setItem(THEME_KEY, isNowLight ? 'light' : 'dark');
  });
};

export const createMarketWidget = (
  container: HTMLElement,
  { activeList, lastLayout, lists, onListsChange, onSymbolChange, symbol }: MarketWidgetOptions,
): MarketWidget => {
  registerWidgetLocales();
  if (!localStorage.getItem(PANEL_WIDTH_KEY)) {
    localStorage.setItem(PANEL_WIDTH_KEY, '320');
  }
  const feed = createDataFeed();
  const quotes = new Map<string, Quote>();
  const isLight = localStorage.getItem(THEME_KEY) === 'light';
  const snrIndicator = createSnrIndicator({
    hasMadeUpBars: () => !widget.getChart().isTimeAligned(),
    isLastBarClosed: (bar, { exchangeTimeZone = 'UTC', interval, symbol: shown }) =>
      isNewestBarComplete(bar, {
        calendar: { timeZone: exchangeTimeZone, type: shown?.type },
        isMarketClosed: quotes.get(shown?.symbol ?? '')?.isMarketClosed ?? false,
        timeframe: interval,
      }),
  });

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
    // A long EMA is off by up to 1% with half as many bars before it.
    historyLimit: 1000,
    layouts: { openLast: true, storage: layoutStorage },
    locale: 'zh-Hant',
    onReady: (_chart, ready) => {
      ready.openPanel('watchlist');
      if (!lastLayout) {
        void ready.getLayoutSession()?.saveAs(DEFAULT_LAYOUT_NAME);
      }
    },
    onSymbolChange,
    persistSettings: true,
    plugins: [
      { kind: 'indicator', plugin: maIndicator },
      { kind: 'indicator', plugin: kdIndicator },
      { kind: 'indicator', plugin: snrIndicator },
    ],
    symbol,
    theme: isLight ? DARK_CHART_THEME : LIGHT_CHART_THEME,
    timeframe: TIMEFRAMES.find((item) => item === lastLayout?.timeframe) ?? DEFAULT_TIMEFRAME,
    timeframes: [...TIMEFRAMES],
    trading: false,
    watchlist: { activeList, lists, onChange: onListsChange, quotes: false },
  });
  const chart = widget.getChart();
  syncTheme(widget, isLight);
  syncNotes(chart, symbol);
  const showDay = syncMarketRules(chart, feed, quotes, symbol);
  chart.on('dataUpdate', ({ payload }) => {
    if (payload.kind === 'bars') {
      colorLastPrice(chart);
    }
  });

  return {
    destroy: () => widget.destroy(),
    reportOutage: () => feed.reportOutage(),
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
      if (id === chart.getSymbol()) {
        showDay(id);
        void feed.refresh(id).then(() => colorLastPrice(chart));
      }
    },
  };
};
