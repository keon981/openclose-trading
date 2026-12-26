import type { BarsSubscription, DataFeed, FeedSubscriber, SymbolInfo } from '@tradecanvas/chart';
import { fetch } from 'void/client';
import {
  TIMEFRAMES,
  type Bar,
  type Instrument,
  type InstrumentType,
  type SourcedBars,
  type Timeframe,
} from '../market/types.ts';
import { unwrap } from '../rpc/envelope.ts';
import { isAdjusted } from './adjustment-switch.ts';
import { toSymbolInfo } from './market-rules.ts';

interface BarsRange extends BarsSubscription {
  before?: number;
  countBack: number;
  signal?: AbortSignal;
}

interface Subscription extends BarsSubscription {
  subscriber: FeedSubscriber;
  /** Refreshes run one after another, so an older answer never lands on a newer one. */
  tail: Promise<void>;
}

/** Where the bars of a chart are from. */
export interface ChartSource extends BarsSubscription, Omit<SourcedBars, 'bars'> {}

type SourceListener = (source: ChartSource) => void;

export interface MarketFeed extends DataFeed {
  findInstrument(symbol: string): Promise<Instrument | null>;
  /** Calls `show` with where bars are from, each time some come. */
  followSource(show: SourceListener): void;
  /** Brings the forming bar of the charts on `symbol` up to date, after a new price came. */
  refresh(symbol: string): Promise<void>;
  /** Tells the charts that the server is out of reach: they load again until it answers. */
  reportOutage(): void;
  /** Whether the prices of Taiwan's stocks come as they are made. */
  setLive(isLive: boolean): void;
}

const TYPE_NAMES: Record<InstrumentType, string> = {
  crypto: '加密貨幣',
  etf: 'ETF',
  futures: '期貨',
  index: '指數',
  stock: '股票',
};

const fetchBars = async ({ signal, ...query }: BarsRange): Promise<SourcedBars> =>
  unwrap(
    await fetch('/api/get-bars', {
      query: {
        ...query,
        isAdjusted: String(isAdjusted()),
        timeframe: query.timeframe as Timeframe,
      },
      signal,
    }),
  );

const getSeriesKey = ({ symbol, timeframe }: BarsSubscription): string => `${symbol}|${timeframe}`;

export const createDataFeed = (): MarketFeed => {
  const instruments = new Map<string, Promise<Instrument | null>>();
  const subscriptions = new Set<Subscription>();
  /** The time of the newest bar each series was given. */
  const newest = new Map<string, number>();
  const sourceListeners: SourceListener[] = [];
  /** The chart keeps the one it was given. */
  const infos = new Map<string, { info: SymbolInfo; instrument: Instrument }>();
  let isLive = false;

  const showDelay = (info: SymbolInfo, { delayMinutes, market }: Instrument): void => {
    info.delayMinutes = isLive && market === 'tw' ? 0 : delayMinutes;
  };

  const loadBars = async (range: BarsRange): Promise<Bar[]> => {
    const { bars, ...origin } = await fetchBars(range);
    const { symbol, timeframe } = range;
    for (const show of sourceListeners) {
      show({ ...origin, symbol, timeframe });
    }
    return bars;
  };

  const findInstrument = (symbol: string): Promise<Instrument | null> => {
    const known = instruments.get(symbol);
    if (known) {
      return known;
    }
    const found = fetch('/api/get-symbol', { query: { symbol } }).then(unwrap);
    instruments.set(symbol, found);
    found.catch(() => instruments.delete(symbol));
    return found;
  };

  const refreshBars = async (subscription: Subscription): Promise<void> => {
    const { subscriber, symbol, timeframe } = subscription;
    const bars = await loadBars({ countBack: 2, symbol, timeframe });
    if (!subscriptions.has(subscription) || bars.length === 0) {
      return;
    }
    const key = getSeriesKey(subscription);
    if (bars[0].time > (newest.get(key) ?? Infinity)) {
      // Bars went by unseen, as when the computer slept: the chart loads them all again.
      subscriber.connection('disconnected');
      return;
    }
    newest.set(key, bars[bars.length - 1].time);
    bars.forEach((bar, index) => subscriber.bar(bar, index < bars.length - 1));
  };

  return {
    findInstrument,
    followSource(show) {
      sourceListeners.push(show);
    },
    async getBars({ before, countBack, signal, symbol, timeframe }) {
      const bars = await loadBars({ before, countBack, signal, symbol, timeframe });
      if (before === undefined && bars.length > 0) {
        newest.set(getSeriesKey({ symbol, timeframe }), bars[bars.length - 1].time);
      }
      return bars;
    },
    name: 'market-watch',
    async refresh(symbol) {
      const shown = [...subscriptions].filter((item) => item.symbol === symbol);
      await Promise.all(
        shown.map((subscription) => {
          subscription.tail = subscription.tail
            .then(() => refreshBars(subscription))
            .catch((error: unknown) =>
              console.warn(`Bars of ${symbol} were not refreshed:`, error),
            );
          return subscription.tail;
        }),
      );
    },
    reportOutage() {
      for (const { subscriber } of subscriptions) {
        subscriber.connection('disconnected');
      }
    },
    async resolveSymbol(symbol) {
      const instrument = await findInstrument(symbol);
      if (!instrument) {
        return null;
      }
      const info = toSymbolInfo(instrument);
      showDelay(info, instrument);
      infos.set(symbol, { info, instrument });
      return info;
    },
    async searchSymbols(query, { limit = 50, signal } = {}) {
      const matches = unwrap(
        await fetch('/api/search-symbols', { query: { limit, query }, signal }),
      );
      return matches.map(({ exchange, id, name, type }) => ({
        description: name,
        exchange,
        symbol: id,
        type: TYPE_NAMES[type],
      }));
    },
    setLive(next) {
      isLive = next;
      for (const { info, instrument } of infos.values()) {
        showDelay(info, instrument);
      }
    },
    subscribeBars({ symbol, timeframe }, subscriber) {
      const subscription = { subscriber, symbol, tail: Promise.resolve(), timeframe };
      subscriptions.add(subscription);
      return () => subscriptions.delete(subscription);
    },
    supportedTimeframes: TIMEFRAMES,
  };
};
