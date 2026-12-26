import { env } from 'void/env';
import { fetchBrokerHistory, getBroker, getHistoryBroker, type Broker } from '../market/brokers.ts';
import {
  getDailySources,
  isSeriesCurrent,
  keepFinalBars,
  type SeriesState,
} from '../market/daily-series.ts';
import { fetchExDates } from '../market/ex-dates.ts';
import { FinMindPlanError } from '../market/finmind.ts';
import { SourceRefusal } from '../market/source-refusal.ts';
import { fetchTaiwanPrices } from '../market/taiwan-prices.ts';
import type { Bar, BarSource, BarsQuery, Instrument, SourcedBars } from '../market/types.ts';
import { createYahooClient, fetchYahooBars } from '../market/yahoo.ts';
import { createCache } from './cache.ts';
import { isListed } from './listed.ts';
import {
  appendSavedBars,
  readSavedBars,
  readSavedState,
  replaceSavedBars,
  type BarRange,
  type NewBars,
  type SeriesKey,
} from './saved-bars.ts';
import { FAILURE_REST, nameSeriesTurn, takeTurn } from './turns.ts';

type DailyQuery = Pick<BarsQuery, 'before' | 'countBack' | 'instrument'> & { isAdjusted: boolean };

interface BarStore {
  append: (key: SeriesKey, added: NewBars) => Promise<void> | void;
  read: (key: SeriesKey, range: BarRange) => Bar[] | Promise<Bar[]>;
  readState: (key: SeriesKey) => Promise<SeriesState | undefined> | SeriesState | undefined;
  replace: (key: SeriesKey, series: NewBars) => Promise<void> | void;
}

const DAY = 24 * 60 * 60_000;
/** More than any stock of Taiwan has traded for. */
const WHOLE_HISTORY = 20_000;
const MOST_HELD = 20;
/** A broker answers for less than a year at a time, from this day on. */
const BROKER_SPAN = 360 * DAY;
const BROKER_EARLIEST = Date.UTC(2010, 0, 1);

const sliceBars = (bars: Bar[], { before = Infinity, countBack }: BarRange): Bar[] =>
  bars.filter(({ time }) => time < before).slice(-countBack);

/** Holds the bars of symbols on no watchlist while the server runs; the oldest makes room. */
const createHeldStore = () => {
  const held = new Map<string, NewBars>();
  const hold = (key: SeriesKey, series: NewBars): void => {
    const name = nameSeriesTurn(key);
    held.delete(name);
    held.set(name, series);
    if (held.size > MOST_HELD) {
      const [oldest] = held.keys();
      held.delete(oldest);
    }
  };
  return {
    append(key: SeriesKey, { bars, checkedAt }: NewBars): void {
      const known = held.get(nameSeriesTurn(key));
      if (known) {
        const all = [...known.bars, ...bars].toSorted((a, b) => a.time - b.time);
        hold(key, { ...known, bars: all, checkedAt });
      }
    },
    drop: (key: SeriesKey) => held.delete(nameSeriesTurn(key)),
    read: (key: SeriesKey, range: BarRange): Bar[] =>
      sliceBars(held.get(nameSeriesTurn(key))?.bars ?? [], range),
    readState(key: SeriesKey): SeriesState | undefined {
      const known = held.get(nameSeriesTurn(key));
      const newest = known?.bars.at(-1)?.time;
      return known && newest !== undefined
        ? { checkedAt: known.checkedAt, newest, source: known.source }
        : undefined;
    },
    replace: hold,
  };
};

const heldStore = createHeldStore();
/** What stands in for the usual source while that one refuses to answer. It is never saved. */
const standIns = createHeldStore();

/** Yahoo's adjusted bars are never saved, not even those of a stock on a watchlist. */
const isSavable = ({ isAdjusted }: Pick<SeriesKey, 'isAdjusted'>, source: BarSource): boolean =>
  !isAdjusted || source !== 'yahoo';

const savedStore: BarStore = {
  append: appendSavedBars,
  read: readSavedBars,
  async readState(key) {
    // Some were saved before that was the rule.
    const state = await readSavedState(key);
    return state && isSavable(key, state.source) ? state : undefined;
  },
  async replace(key, series) {
    if (!isSavable(key, series.source)) {
      heldStore.replace(key, series);
      return;
    }
    await replaceSavedBars(key, series);
    heldStore.drop(key);
  },
};

/** Where a series is kept. One of a listed stock is only held when it may not be saved. */
const findStore = async (key: SeriesKey): Promise<BarStore> => {
  const held = heldStore.readState(key);
  return (held && !isSavable(key, held.source)) || !(await isListed(key.symbol))
    ? heldStore
    : savedStore;
};

const toDate = (time: number): string => new Date(time).toISOString().slice(0, 10);

const getTaipeiDate = (): string => toDate(Date.now() + 8 * 60 * 60_000);

const getSources = (instrument: Instrument, isAdjusted: boolean): BarSource[] =>
  getDailySources(instrument, isAdjusted, {
    broker: getHistoryBroker()?.id,
    hasFinMind: Boolean(env.FINMIND_TOKEN) && !isAdjustedRefused,
  });

/** Whether FinMind said that the plan of the key has no adjusted prices, while the server runs. */
let isAdjustedRefused = false;

const fetchBrokerDays = async (
  broker: Broker,
  { instrument, isAdjusted }: Pick<DailyQuery, 'instrument' | 'isAdjusted'>,
  { from, to }: { from: number; to: number },
): Promise<Bar[]> => {
  const bars: Bar[] = [];
  for (let start = from; start <= to; start += BROKER_SPAN) {
    const range = { from: toDate(start), to: toDate(Math.min(to, start + BROKER_SPAN - DAY)) };
    bars.push(
      ...(await fetchBrokerHistory(broker, { instrument, isAdjusted, timeframe: '1d' }, range)),
    );
  }
  return bars;
};

/** Daily bars of a source, from a date on or all of them; of a broker the last year at first. */
const fetchDays = async (
  source: BarSource,
  { instrument, isAdjusted }: Pick<DailyQuery, 'instrument' | 'isAdjusted'>,
  from?: number,
): Promise<Bar[]> => {
  if (source === 'finmind') {
    return fetchTaiwanPrices(instrument.id, {
      from: from === undefined ? undefined : toDate(from),
      isAdjusted,
    });
  }
  if (source === 'fubon' || source === 'fugle') {
    const broker = getBroker(source);
    if (!broker) {
      throw new SourceRefusal('存檔來源的券商金鑰已經移除');
    }
    const now = Date.now();
    return fetchBrokerDays(
      broker,
      { instrument, isAdjusted },
      { from: from ?? now - BROKER_SPAN + DAY, to: now },
    );
  }
  const bars = await fetchYahooBars(createYahooClient(), {
    countBack: from === undefined ? WHOLE_HISTORY : Math.ceil((Date.now() - from) / DAY) + 1,
    instrument,
    isAdjusted,
    timeframe: '1d',
  });
  return from === undefined ? bars : bars.filter(({ time }) => time >= from);
};

/** The first of `sources` that has any bars, with them. */
const fetchFromBest = async (
  sources: BarSource[],
  query: Pick<DailyQuery, 'instrument' | 'isAdjusted'>,
): Promise<{ bars: Bar[]; source: BarSource }> => {
  for (const source of sources) {
    try {
      const bars = await fetchDays(source, query);
      if (bars.length > 0) {
        return { bars, source };
      }
    } catch (error) {
      const isLast = source === sources.at(-1);
      if (error instanceof FinMindPlanError && query.isAdjusted) {
        isAdjustedRefused = true;
      } else if (isLast || query.instrument.type !== 'index') {
        throw error;
      }
      console.error(`Daily bars of ${query.instrument.id} from ${source} failed:`, error);
    }
  }
  return { bars: [], source: sources[0] };
};

/** The series a broker has nothing older of, while the server runs. */
const complete = new Set<string>();

/** When each series whose source failed may be asked for again, while the server runs. */
const restUntil = new Map<string, number>();

const EX_DATES_TTL = 30 * 60_000;
const rememberExDates = createCache<Map<string, string[]>>(20);

/** Whether a stock went ex-dividend after `newest`, which changes all of its older prices. */
const hasGoneEx = async ({ id, sourceSymbol }: Instrument, newest: number): Promise<boolean> => {
  const exchange = sourceSymbol.endsWith('.TWO') ? 'tpex' : 'twse';
  const range = { from: toDate(newest + DAY), to: getTaipeiDate() };
  if (range.from > range.to) {
    return false;
  }
  const name = `${exchange}|${range.from}|${range.to}`;
  const dates = await rememberExDates(name, EX_DATES_TTL, () => fetchExDates(exchange, range));
  return dates.has(id);
};

/** Asks the best of `sources` for what `store` lacks. */
const updateStore = async (
  store: BarStore,
  sources: BarSource[],
  { instrument, isAdjusted }: Pick<DailyQuery, 'instrument' | 'isAdjusted'>,
): Promise<void> => {
  const key = { isAdjusted, symbol: instrument.id };
  const state = await store.readState(key);
  if (state && isSeriesCurrent(state)) {
    return;
  }
  const checkedAt = Date.now();
  if (state) {
    const { newest, source: known } = state;
    const name = `${known}|${nameSeriesTurn(key)}`;
    if (checkedAt < (restUntil.get(name) ?? 0)) {
      return;
    }
    let added: Bar[];
    try {
      if (isAdjusted && instrument.type !== 'index' && (await hasGoneEx(instrument, newest))) {
        const bars = keepFinalBars(await fetchDays(known, { instrument, isAdjusted }), known);
        if (bars.length > 0) {
          await store.replace(key, { bars, checkedAt, source: known });
          complete.delete(name);
          return;
        }
      }
      added = await fetchDays(known, { instrument, isAdjusted }, newest + DAY);
    } catch (error) {
      if (error instanceof SourceRefusal) {
        throw error;
      }
      // What is known can still be shown. The source did not answer, so it does not count as asked.
      console.error(`New days of ${instrument.id} failed:`, error);
      restUntil.set(name, Date.now() + FAILURE_REST);
      return;
    }
    await store.append(key, { bars: keepFinalBars(added, known), checkedAt, source: known });
    return;
  }
  const { bars, source } = await fetchFromBest(sources, { instrument, isAdjusted });
  const known = keepFinalBars(bars, source);
  if (known.length > 0) {
    await store.replace(key, { bars: known, checkedAt, source });
  }
};

/** Reads bars, first getting the older ones a broker was not asked for yet. */
const readReachingBack = async (
  store: BarStore,
  { before, countBack, instrument, isAdjusted }: DailyQuery,
): Promise<Bar[]> => {
  const key = { isAdjusted, symbol: instrument.id };
  const range = { before, countBack };
  const state = await store.readState(key);
  if (!state) {
    return [];
  }
  let bars = await store.read(key, range);
  if (state.source !== 'fubon' && state.source !== 'fugle') {
    return bars;
  }
  const broker = getBroker(state.source);
  const name = `${state.source}|${nameSeriesTurn(key)}`;
  while (broker && bars.length < countBack && !complete.has(name)) {
    const [oldest] = await store.read(key, { countBack: WHOLE_HISTORY });
    const to = oldest.time - DAY;
    const from = Math.max(BROKER_EARLIEST, to - BROKER_SPAN + DAY);
    const older =
      to < BROKER_EARLIEST
        ? []
        : await fetchBrokerDays(broker, { instrument, isAdjusted }, { from, to });
    if (older.length === 0) {
      complete.add(name);
    } else {
      await store.append(key, { bars: older, checkedAt: state.checkedAt, source: state.source });
      bars = await store.read(key, range);
    }
  }
  return bars;
};

/** Up to `countBack` daily bars of a Taiwan stock, without the forming one. */
export const loadDailyBars = ({
  before,
  countBack,
  instrument,
  isAdjusted,
}: DailyQuery): Promise<SourcedBars> => {
  const key = { isAdjusted, symbol: instrument.id };
  return takeTurn(nameSeriesTurn(key), async () => {
    const sources = getSources(instrument, isAdjusted);
    const range = { before, countBack, instrument, isAdjusted };
    let store = await findStore(key);
    let bars: Bar[];
    let reason: string | undefined;
    try {
      await updateStore(store, sources, { instrument, isAdjusted });
      store = await findStore(key);
      bars = await readReachingBack(store, range);
    } catch (error) {
      if (!(error instanceof SourceRefusal)) {
        throw error;
      }
      ({ reason } = error);
      store = standIns;
      await updateStore(store, ['yahoo'], { instrument, isAdjusted });
      bars = await store.read(key, { before, countBack });
    }
    const state = await store.readState(key);
    return {
      bars,
      isStandIn: reason !== undefined,
      reason,
      source: state?.source ?? sources[0],
    };
  });
};

/** Gets a whole series again from the best source there is now, in the place of the one known. */
export const refetchDailyBars = (instrument: Instrument, isAdjusted: boolean): Promise<void> => {
  const key = { isAdjusted, symbol: instrument.id };
  return takeTurn(nameSeriesTurn(key), async () => {
    const [{ bars, source }, isSaved] = await Promise.all([
      fetchFromBest(getSources(instrument, isAdjusted), { instrument, isAdjusted }),
      isListed(instrument.id),
    ]);
    const known = keepFinalBars(bars, source);
    if (known.length === 0) {
      throw new Error(`${source} has no bars of ${instrument.id}`);
    }
    await (isSaved ? savedStore : heldStore).replace(key, {
      bars: known,
      checkedAt: Date.now(),
      source,
    });
    complete.delete(`${source}|${nameSeriesTurn(key)}`);
  });
};

/**
 * Saves what a listed stock lacks since a source ran out of requests. Adjusted bars are only saved
 * from a source with a key, never from Yahoo.
 */
export const fillSavedBars = async (instrument: Instrument, isAdjusted: boolean): Promise<void> => {
  const key = { isAdjusted, symbol: instrument.id };
  await takeTurn(nameSeriesTurn(key), async () => {
    const sources = getSources(instrument, isAdjusted).filter((source) => isSavable(key, source));
    const isFillable = sources.length > 0 || (await savedStore.readState(key));
    if (isFillable && (await isListed(instrument.id))) {
      await updateStore(savedStore, sources, { instrument, isAdjusted });
    }
  });
};
