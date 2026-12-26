import { createVoidFatePublisher } from 'void-fate/server';
import { defineDurableState } from 'void/durable';
import { fateStream } from '../src/fate/live.ts';
import { fetchBinanceQuotes } from '../src/market/binance.ts';
import { fetchBrokerQuotes, getLiveBroker, QUOTES_A_MINUTE } from '../src/market/brokers.ts';
import { expectsPrices } from '../src/market/sessions.ts';
import { SourceRefusal } from '../src/market/source-refusal.ts';
import type { Instrument, QuoteSnapshot } from '../src/market/types.ts';
import { createYahooClient, fetchYahooQuotes, type YahooClient } from '../src/market/yahoo.ts';
import { hasInstruments, readInstruments, syncCatalog } from '../src/server/catalog.ts';
import { loadFuturesQuotes } from '../src/server/futures.ts';
import { addQuoteRows, saveQuotes } from '../src/server/quotes.ts';

/**
 * `database` holds the futures of Taiwan, which are collected once a session is over. The stocks of
 * Taiwan are asked for once, with `taiwan`, or while a page wants them live polled from `broker`.
 */
type SourceName = 'binance' | 'broker' | 'database' | 'taiwan' | 'yahoo';

interface SourceState {
  failures: number;
  nextPollAt: number;
  /** Since when the polls bring nothing new. */
  quietSince?: number;
}

interface GatewayState {
  /**
   * When each symbol was last asked of the broker, which answers for one at a time. A state kept
   * from before there was one lacks it and `liveUntil`.
   */
  askedAt?: Record<string, number>;
  catalogDueAt: number;
  /** When each watched symbol stops being polled unless a page asks for it again. */
  leases: Record<string, number>;
  /** When the broker stops being polled unless a page asks for it again. */
  liveUntil?: number;
  /** Why the broker is no longer polled. */
  refusal?: string;
  /** Symbols whose market closed, or that are asked for once, and whose last prices are in. */
  settled: Record<string, boolean>;
  sources: Partial<Record<SourceName, SourceState>>;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;

/** A page renews its lease every 30 seconds. */
const LEASE = 90 * SECOND;
const SOURCE_NAMES = ['binance', 'broker', 'database', 'taiwan', 'yahoo'] as const;
const POLL_EVERY: Record<SourceName, number> = {
  binance: 3 * SECOND,
  broker: 3 * SECOND,
  database: MINUTE,
  taiwan: 15 * SECOND,
  yahoo: 15 * SECOND,
};
/**
 * After as long as this many polls of a source take, without anything new, the market is taken to be
 * on holiday and asked less often. For Yahoo that outlasts the 20 minutes its first prices of a day
 * can be late.
 */
const QUIET_ROUNDS = 100;
const QUIET_POLL_EVERY = 5 * MINUTE;
const QUIET_BROKER_POLL_EVERY = 30 * SECOND;
/** Failures in a row after which live prices are given up. */
const BROKER_FAILURES = 3;
const LONGEST_BACKOFF = 10 * MINUTE;
const CATALOG_RETRY = 10 * MINUTE;

const QUOTE_FIELDS = [
  'change',
  'changePercent',
  'high',
  'isMarketClosed',
  'last',
  'low',
  'open',
  'prevClose',
  'time',
  'volume',
];

const NO_KEY = '即時報價需要富果或富邦的金鑰。填進專案的 .env 後重新啟動就能使用。';

const createSource = (): SourceState => ({ failures: 0, nextPollAt: 0 });

/** Kept between polls for its Yahoo session; one that failed is replaced. */
let yahoo: YahooClient | undefined;

const getYahoo = (): YahooClient => (yahoo ??= createYahooClient());

const isLive = ({ liveUntil = 0 }: GatewayState): boolean => liveUntil > Date.now();

const getSource = ({ market }: Instrument, state: GatewayState): SourceName => {
  switch (market) {
    case 'crypto':
      return 'binance';
    case 'taifex':
      return 'database';
    case 'tw':
      return isLive(state) ? 'broker' : 'taiwan';
    default:
      return 'yahoo';
  }
};

/**
 * Yahoo's prices of Taiwan, with the indices it has none of from the broker, if there is a key. That
 * the broker fails must not cost the prices that did come.
 */
const fetchTaiwanQuotes = async (instruments: Instrument[]): Promise<QuoteSnapshot[]> => {
  const quotes = await fetchYahooQuotes(getYahoo(), instruments);
  const known = new Set(quotes.map(({ id }) => id));
  const missing = instruments.filter(({ id, type }) => type === 'index' && !known.has(id));
  const broker = getLiveBroker();
  if (missing.length === 0 || !broker) {
    return quotes;
  }
  try {
    return [...quotes, ...(await fetchBrokerQuotes(broker, missing))];
  } catch (error) {
    console.error(`Quotes of indices from ${broker.id} failed:`, error);
    return quotes;
  }
};

const fetchQuotes = (source: SourceName, instruments: Instrument[]): Promise<QuoteSnapshot[]> => {
  switch (source) {
    case 'binance':
      return fetchBinanceQuotes(instruments);
    case 'broker': {
      const broker = getLiveBroker();
      if (!broker) {
        throw new SourceRefusal(NO_KEY);
      }
      return fetchBrokerQuotes(broker, instruments);
    }
    case 'database':
      return loadFuturesQuotes(instruments);
    case 'taiwan':
      return fetchTaiwanQuotes(instruments);
    case 'yahoo':
      return fetchYahooQuotes(getYahoo(), instruments);
  }
};

const publish = async (ids: string[]): Promise<void> => {
  const publisher = createVoidFatePublisher(fateStream);
  await Promise.all(ids.map((id) => publisher.update('Quote', id, { changed: QUOTE_FIELDS })));
};

/**
 * How many symbols to ask the broker for at once and how long to wait after that, so that a round
 * of `count` symbols takes as long as its limit requires, and no less than a poll of the others.
 */
export const paceBroker = (perMinute: number, count: number): { batch: number; wait: number } => {
  const batch = Math.min(count, Math.max(1, Math.floor(perMinute / 60)));
  const wait = Math.max((batch / perMinute) * MINUTE, (batch / count) * POLL_EVERY.broker);
  return { batch, wait };
};

/** Polls one source for the symbols that are due and returns when to come back. */
const pollSource = async (
  name: SourceName,
  source: SourceState,
  instruments: Instrument[],
  state: GatewayState,
): Promise<number> => {
  const { settled } = state;
  const askedAt = (state.askedAt ??= {});
  const now = Date.now();
  // What was collected can come in at any hour, and asking for it costs nothing.
  const wanted = instruments.filter(
    (item) =>
      getSource(item, state) === name &&
      (name === 'database' || (name !== 'taiwan' && expectsPrices(item, now)) || !settled[item.id]),
  );
  if (wanted.length === 0) {
    source.quietSince = undefined;
    return now + POLL_EVERY[name];
  }

  let due = wanted;
  let wait = POLL_EVERY[name];
  if (name === 'broker') {
    const pace = paceBroker(QUOTES_A_MINUTE[getLiveBroker()?.id ?? 'fugle'], wanted.length);
    due = wanted
      .toSorted((a, b) => (askedAt[a.id] ?? 0) - (askedAt[b.id] ?? 0))
      .slice(0, pace.batch);
    wait = pace.wait;
    for (const { id } of due) {
      askedAt[id] = now;
    }
  }

  try {
    const moved = await saveQuotes(await fetchQuotes(name, due));
    await publish(moved);
    for (const item of due) {
      settled[item.id] = name === 'taiwan' || name === 'broker' || !expectsPrices(item, now);
    }
    source.failures = 0;
    source.quietSince = moved.length > 0 ? undefined : (source.quietSince ?? now);
    if (
      source.quietSince !== undefined &&
      now - source.quietSince >= QUIET_ROUNDS * POLL_EVERY[name]
    ) {
      return now + (name === 'broker' ? QUIET_BROKER_POLL_EVERY : QUIET_POLL_EVERY);
    }
    return now + wait;
  } catch (error) {
    console.error(`${name} quotes failed:`, error);
    if (name === 'taiwan' || name === 'yahoo') {
      yahoo = undefined;
    }
    source.failures += 1;
    source.quietSince = undefined;
    const isRefused = error instanceof SourceRefusal;
    if (name === 'broker' && (isRefused || source.failures >= BROKER_FAILURES)) {
      state.liveUntil = 0;
      state.refusal = isRefused ? error.reason : `${getLiveBroker()?.name}連不上，請稍後再試。`;
    }
    return now + Math.min(POLL_EVERY[name] * 2 ** source.failures, LONGEST_BACKOFF);
  }
};

/** Polls the sources whose time has come and returns when the next one is due. */
const pollDueSources = async (state: GatewayState): Promise<number> => {
  const { leases, sources } = state;
  const now = Date.now();
  const instruments = await readInstruments(Object.keys(leases));
  const pollTimes = await Promise.all(
    SOURCE_NAMES.map(async (name) => {
      const source = (sources[name] ??= createSource());
      if (now >= source.nextPollAt) {
        source.nextPollAt = await pollSource(name, source, instruments, state);
      }
      return source.nextPollAt;
    }),
  );
  return Math.min(...pollTimes);
};

const refreshCatalog = async (state: GatewayState): Promise<void> => {
  const isComplete = await syncCatalog(getYahoo());
  state.catalogDueAt = Date.now() + (isComplete ? DAY : CATALOG_RETRY);
};

/**
 * The one place that asks the sources for quotes. Pages lease the symbols they show; while any
 * lease runs, an alarm polls them, stores what moved and pushes it to every open page.
 */
export const QuoteGateway = defineDurableState({
  async alarm(context) {
    const { state } = context;
    const now = Date.now();
    state.leases = Object.fromEntries(
      Object.entries(state.leases).filter(([, expiresAt]) => expiresAt > now),
    );
    if (Object.keys(state.leases).length === 0) {
      return;
    }
    if (now >= state.catalogDueAt) {
      await refreshCatalog(state);
    }
    await context.setAlarm(await pollDueSources(state));
  },
  initialState: {
    catalogDueAt: 0,
    leases: {},
    settled: {},
    sources: {},
  } as GatewayState,
  methods: {
    async ensureCatalog({ state }) {
      if (Date.now() >= state.catalogDueAt || !(await hasInstruments())) {
        await refreshCatalog(state);
      }
    },
    /**
     * Keeps `ids` polled for the next while. Those not watched yet have their prices stored by the
     * time this returns, as a closed market would send no change to a page that came too early. A
     * page that `isOpening` has them all asked for again. Returns why live prices stopped, if a
     * page that wants them live is not getting them.
     */
    async watch(
      context,
      ids: string[],
      options: { isOpening: boolean; live: 'keep' | 'off' | 'start' },
    ): Promise<string | undefined> {
      const { state } = context;
      const now = Date.now();
      const wasLive = isLive(state);
      if (options.live === 'start') {
        state.refusal = getLiveBroker() ? undefined : NO_KEY;
        state.sources.broker = createSource();
      }
      if (options.live !== 'off' && !state.refusal) {
        state.liveUntil = now + LEASE;
      }
      const isStarting = !wasLive && isLive(state);
      const added = ids.filter(
        (id) => options.isOpening || isStarting || !(state.leases[id] > now),
      );
      for (const id of ids) {
        state.leases[id] = now + LEASE;
      }
      if (added.length === 0) {
        return options.live === 'off' ? undefined : state.refusal;
      }
      await addQuoteRows(added);
      for (const id of added) {
        state.settled[id] = false;
        delete state.askedAt?.[id];
      }
      for (const source of Object.values(state.sources)) {
        if (source.failures === 0) {
          source.nextPollAt = now;
          source.quietSince = undefined;
        }
      }
      await context.setAlarm(await pollDueSources(state));
      return options.live === 'off' ? undefined : state.refusal;
    },
  },
});

export default QuoteGateway;
