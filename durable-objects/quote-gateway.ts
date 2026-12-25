import { createVoidFatePublisher } from 'void-fate/server';
import { defineDurableState } from 'void/durable';
import { fateStream } from '../src/fate/live.ts';
import { fetchBinanceQuotes } from '../src/market/binance.ts';
import { expectsPrices } from '../src/market/sessions.ts';
import type { Instrument, QuoteSnapshot } from '../src/market/types.ts';
import { createYahooClient, fetchYahooQuotes, type YahooClient } from '../src/market/yahoo.ts';
import { hasInstruments, readInstruments, syncCatalog } from '../src/server/catalog.ts';
import { addQuoteRows, saveQuotes } from '../src/server/quotes.ts';

type SourceName = 'binance' | 'yahoo';

interface SourceState {
  failures: number;
  nextPollAt: number;
  /** Polls in a row that brought nothing new. */
  quietPolls: number;
}

interface GatewayState {
  catalogDueAt: number;
  /** When each watched symbol stops being polled unless a page asks for it again. */
  leases: Record<string, number>;
  /** Symbols whose market closed and whose last prices are in. */
  settled: Record<string, boolean>;
  sources: Record<SourceName, SourceState>;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;

/** A page renews its lease every 30 seconds. */
const LEASE = 90 * SECOND;
const SOURCE_NAMES = ['binance', 'yahoo'] as const;
const POLL_EVERY: Record<SourceName, number> = { binance: 3 * SECOND, yahoo: 15 * SECOND };
/**
 * After this many quiet polls the market is taken to be on holiday and asked less often. At 15
 * seconds each they outlast the 20 minutes the first prices of a day can be late.
 */
const QUIET_POLLS = 100;
const QUIET_POLL_EVERY = 5 * MINUTE;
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

const createSource = (): SourceState => ({ failures: 0, nextPollAt: 0, quietPolls: 0 });

/** Kept between polls for its Yahoo session; one that failed is replaced. */
let yahoo: YahooClient | undefined;

const getYahoo = (): YahooClient => (yahoo ??= createYahooClient());

const getSource = ({ market }: Instrument): SourceName =>
  market === 'crypto' ? 'binance' : 'yahoo';

const fetchQuotes = (source: SourceName, instruments: Instrument[]): Promise<QuoteSnapshot[]> =>
  source === 'binance'
    ? fetchBinanceQuotes(instruments)
    : fetchYahooQuotes(getYahoo(), instruments);

const publish = async (ids: string[]): Promise<void> => {
  const publisher = createVoidFatePublisher(fateStream);
  await Promise.all(ids.map((id) => publisher.update('Quote', id, { changed: QUOTE_FIELDS })));
};

/** Polls one source for the symbols that are due and returns when to come back. */
const pollSource = async (
  name: SourceName,
  source: SourceState,
  instruments: Instrument[],
  settled: Record<string, boolean>,
): Promise<number> => {
  const now = Date.now();
  const due = instruments.filter(
    (item) => getSource(item) === name && (expectsPrices(item, now) || !settled[item.id]),
  );
  if (due.length === 0) {
    source.quietPolls = 0;
    return now + POLL_EVERY[name];
  }

  try {
    const moved = await saveQuotes(await fetchQuotes(name, due));
    await publish(moved);
    for (const item of due) {
      settled[item.id] = !expectsPrices(item, now);
    }
    source.failures = 0;
    source.quietPolls = moved.length > 0 ? 0 : source.quietPolls + 1;
    return now + (source.quietPolls >= QUIET_POLLS ? QUIET_POLL_EVERY : POLL_EVERY[name]);
  } catch (error) {
    console.error(`${name} quotes failed:`, error);
    if (name === 'yahoo') {
      yahoo = undefined;
    }
    source.failures += 1;
    return now + Math.min(POLL_EVERY[name] * 2 ** source.failures, LONGEST_BACKOFF);
  }
};

/** Polls the sources whose time has come and returns when the next one is due. */
const pollDueSources = async ({ leases, settled, sources }: GatewayState): Promise<number> => {
  const now = Date.now();
  const instruments = await readInstruments(Object.keys(leases));
  await Promise.all(
    SOURCE_NAMES.filter((name) => now >= sources[name].nextPollAt).map(async (name) => {
      sources[name].nextPollAt = await pollSource(name, sources[name], instruments, settled);
    }),
  );
  return Math.min(...SOURCE_NAMES.map((name) => sources[name].nextPollAt));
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
    sources: { binance: createSource(), yahoo: createSource() },
  } as GatewayState,
  methods: {
    async ensureCatalog({ state }) {
      if (Date.now() >= state.catalogDueAt || !(await hasInstruments())) {
        await refreshCatalog(state);
      }
    },
    /**
     * Keeps `ids` polled for the next while. Those not watched yet have their prices stored by the
     * time this returns, as a closed market would send no change to a page that came too early.
     */
    async watch(context, ids: string[]) {
      const { state } = context;
      const now = Date.now();
      const added = ids.filter((id) => !(state.leases[id] > now));
      for (const id of ids) {
        state.leases[id] = now + LEASE;
      }
      if (added.length === 0) {
        return;
      }
      await addQuoteRows(added);
      for (const id of added) {
        state.settled[id] = false;
      }
      for (const source of Object.values(state.sources)) {
        if (source.failures === 0) {
          source.nextPollAt = now;
          source.quietPolls = 0;
        }
      }
      await context.setAlarm(await pollDueSources(state));
    },
  },
});

export default QuoteGateway;
