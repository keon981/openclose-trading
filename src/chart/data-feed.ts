import type { BarsSubscription, DataFeed, FeedSubscriber, SymbolInfo } from '@tradecanvas/chart';
import { fetch } from 'void/client';
import { isIntraday, startOfPeriod } from '../market/bars.ts';
import { formLiveBar, type DayQuote } from '../market/daily-series.ts';
import { getTradingDate } from '../market/sessions.ts';
import { isTaiwanFutures } from '../market/taiwan-futures.ts';
import {
  TIMEFRAMES,
  type Bar,
  type BarSource,
  type Instrument,
  type InstrumentType,
  type SourcedBars,
  type Timeframe,
} from '../market/types.ts';
import { unwrap } from '../rpc/envelope.ts';
import { canAdjust, isAdjusted, isFuturesAdjusted } from './adjustment-switch.ts';
import { toSymbolInfo } from './market-rules.ts';

interface BarsRange extends BarsSubscription {
  before?: number;
  countBack: number;
  signal?: AbortSignal;
}

interface Subscription extends BarsSubscription {
  /** The minute, or the day of a chart that only a quote moves, whose bars were asked for last. */
  refreshedFor?: number;
  subscriber: FeedSubscriber;
  /** Changes run one after another, so an older answer never lands on a newer one. */
  tail: Promise<void>;
}

/** Where the bars of a chart are from. */
export interface ChartSource extends BarsSubscription, Omit<SourcedBars, 'bars'> {}

type SourceListener = (source: ChartSource) => void;

export interface MarketFeed extends DataFeed {
  findInstrument(symbol: string): Promise<Instrument | null>;
  /** Calls `show` with where bars are from, each time some come. */
  followSource(show: SourceListener): void;
  /** Tells the charts that the server is out of reach: they load again until it answers. */
  reportOutage(): void;
  /** Whether the prices of Taiwan's stocks come as they are made. */
  setLive(state: LiveState): void;
  /** Brings the forming bar of the charts on `symbol` up to date with a new price. */
  showQuote(symbol: string, quote: DayQuote): Promise<void>;
}

/** Prices are `starting` to be live until the server says that they are. */
export type LiveState = 'off' | 'on' | 'starting';

/** The newest bar the server gave, with where it is from. */
interface NewestBar {
  bar: Bar;
  source: BarSource;
}

const MINUTE = 60_000;
const WIDTHS: Partial<Record<string, number>> = {
  '15m': 15 * MINUTE,
  '1h': 60 * MINUTE,
  '1m': MINUTE,
  '30m': 30 * MINUTE,
  '5m': 5 * MINUTE,
};

const getUnit = (timeframe: string): 'day' | 'month' | 'week' =>
  timeframe === '1M' ? 'month' : timeframe === '1w' ? 'week' : 'day';

/** Whether a price belongs to `bar`, the newest one of a chart. */
const isWithin = (
  bar: Bar,
  time: number,
  { instrument, timeframe }: { instrument: Instrument; timeframe: string },
): boolean => {
  const width = WIDTHS[timeframe];
  return width
    ? time >= bar.time && time < bar.time + width
    : startOfPeriod(getTradingDate(time, instrument), getUnit(timeframe)) === bar.time;
};

const TYPE_NAMES: Record<InstrumentType, string> = {
  bond_etf: '債券 ETF',
  crypto: '加密貨幣',
  etf: 'ETF',
  etn: 'ETN',
  futures: '期貨',
  index: '指數',
  preferred: '特別股',
  reit: 'REIT',
  stock: '股票',
  tdr: 'TDR',
};

const fetchBars = async ({ signal, ...query }: BarsRange): Promise<SourcedBars> =>
  unwrap(
    await fetch('/api/get-bars', {
      query: {
        ...query,
        isAdjusted: String(isTaiwanFutures(query.symbol) ? isFuturesAdjusted() : isAdjusted()),
        timeframe: query.timeframe as Timeframe,
      },
      signal,
    }),
  );

const getSeriesKey = ({ symbol, timeframe }: BarsSubscription): string => `${symbol}|${timeframe}`;

export const createDataFeed = (): MarketFeed => {
  const instruments = new Map<string, Promise<Instrument | null>>();
  const subscriptions = new Set<Subscription>();
  const newest = new Map<string, NewestBar>();
  const quotes = new Map<string, DayQuote>();
  const sourceListeners: SourceListener[] = [];
  /** The chart keeps the one it was given. */
  const infos = new Map<string, { info: SymbolInfo; instrument: Instrument }>();
  let isLive = false;

  const showDelay = (info: SymbolInfo, { delayMinutes, market }: Instrument): void => {
    info.delayMinutes = isLive && market === 'tw' ? 0 : delayMinutes;
  };

  const loadBars = async (range: BarsRange): Promise<Omit<SourcedBars, 'isStandIn'>> => {
    const { bars, ...origin } = await fetchBars(range);
    const { symbol, timeframe } = range;
    for (const show of sourceListeners) {
      show({ ...origin, symbol, timeframe });
    }
    return { bars, source: origin.source };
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
    const { bars, source } = await loadBars({ countBack: 2, symbol, timeframe });
    if (!subscriptions.has(subscription) || bars.length === 0) {
      return;
    }
    const key = getSeriesKey(subscription);
    if (bars[0].time > (newest.get(key)?.bar.time ?? Infinity)) {
      // Bars went by unseen, as when the computer slept: the chart loads them all again.
      subscriber.connection('disconnected');
      return;
    }
    newest.set(key, { bar: bars[bars.length - 1], source });
    bars.forEach((bar, index) => subscriber.bar(bar, index < bars.length - 1));
  };

  /** The day of a Taiwan stock is made of its quote, and only while live: the server has none. */
  const showLiveDay = async (
    subscription: Subscription,
    instrument: Instrument,
    quote: DayQuote,
  ): Promise<void> => {
    const { subscriber, timeframe } = subscription;
    const today = getTradingDate(quote.time, instrument);
    const isNewDay = subscription.refreshedFor !== undefined && subscription.refreshedFor < today;
    subscription.refreshedFor = today;
    if (isNewDay) {
      await refreshBars(subscription);
    }
    const known = newest.get(getSeriesKey(subscription));
    const bar =
      known &&
      formLiveBar(quote, {
        instrument,
        isAdjusted: isAdjusted() && canAdjust(instrument, timeframe),
        newest: known.bar,
        source: known.source,
        unit: getUnit(timeframe),
      });
    if (bar && isLive && subscriptions.has(subscription)) {
      subscriber.bar(bar, false);
    }
  };

  /** Moves the newest bar at once, and asks for it once a minute: a quote misses trades and volume. */
  const showPrice = async (
    subscription: Subscription,
    instrument: Instrument,
    { last, time }: DayQuote,
  ): Promise<void> => {
    const { subscriber, timeframe } = subscription;
    const minute = Math.floor(time / MINUTE);
    if (subscription.refreshedFor !== minute) {
      subscription.refreshedFor = minute;
      await refreshBars(subscription);
      return;
    }
    const key = getSeriesKey(subscription);
    const known = newest.get(key);
    if (known && isWithin(known.bar, time, { instrument, timeframe })) {
      const { high, low } = known.bar;
      const bar = {
        ...known.bar,
        close: last,
        high: Math.max(high, last),
        low: Math.min(low, last),
      };
      newest.set(key, { ...known, bar });
      subscriber.bar(bar, false);
    }
  };

  const applyQuote = async (subscription: Subscription): Promise<void> => {
    const { symbol, timeframe } = subscription;
    const instrument = await findInstrument(symbol);
    const quote = quotes.get(symbol);
    if (!instrument || !quote || !subscriptions.has(subscription)) {
      return;
    }
    if (instrument.market !== 'tw') {
      await showPrice(subscription, instrument, quote);
    } else if (isLive) {
      const show = isIntraday(timeframe) ? showPrice : showLiveDay;
      await show(subscription, instrument, quote);
    }
  };

  const queueQuote = (subscription: Subscription): Promise<void> => {
    subscription.tail = subscription.tail
      .then(() => applyQuote(subscription))
      .catch((error: unknown) =>
        console.warn(`Bars of ${subscription.symbol} were not refreshed:`, error),
      );
    return subscription.tail;
  };

  return {
    findInstrument,
    followSource(show) {
      sourceListeners.push(show);
    },
    async getBars({ before, countBack, signal, symbol, timeframe }) {
      const { bars, source } = await loadBars({ before, countBack, signal, symbol, timeframe });
      const bar = bars.at(-1);
      if (before === undefined && bar) {
        newest.set(getSeriesKey({ symbol, timeframe }), { bar, source });
      }
      return bars;
    },
    name: 'market-watch',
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
      isLive = next === 'on';
      if (!isLive) {
        // Those of Taiwan's stocks come from another source from here on. The first live ones are in
        // before the server's word is, and a closed market sends no more: `on` has to keep them.
        quotes.clear();
      }
      for (const { info, instrument } of infos.values()) {
        showDelay(info, instrument);
      }
    },
    async showQuote(symbol, quote) {
      quotes.set(symbol, quote);
      const shown = [...subscriptions].filter((item) => item.symbol === symbol);
      await Promise.all(shown.map(queueQuote));
    },
    subscribeBars({ symbol, timeframe }, subscriber) {
      const subscription: Subscription = {
        subscriber,
        symbol,
        tail: Promise.resolve(),
        timeframe,
      };
      subscriptions.add(subscription);
      void queueQuote(subscription);
      return () => subscriptions.delete(subscription);
    },
    supportedTimeframes: TIMEFRAMES,
  };
};
