import { env } from 'void/env';
import { fetchBrokerHistory, getBroker, getHistoryBroker, type Broker } from '../market/brokers.ts';
import {
  getDailySources,
  isSamePrice,
  isSeriesCurrent,
  keepFinalBars,
  type SeriesState,
} from '../market/daily-series.ts';
import { fetchExDays, type ExDay } from '../market/ex-dates.ts';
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

/**
 * How often in a row a source had the day a stock went ex, with the older prices as they were, by
 * the name of the series. It is known while the server runs.
 */
const unadjusted = new Map<string, { count: number; exDate: number }>();
/** How many such answers it takes to stop asking. */
const MOST_UNADJUSTED = 3;

const isAwaitingAdjustment = (key: SeriesKey): boolean =>
  (unadjusted.get(nameSeriesTurn(key))?.count ?? 0) >= MOST_UNADJUSTED;

const savedStore: BarStore = {
  append: appendSavedBars,
  read: readSavedBars,
  async readState(key) {
    // Some were saved before that was the rule.
    const state = await readSavedState(key);
    return state && isSavable(key, state.source) ? state : undefined;
  },
  async replace(key, series) {
    unadjusted.delete(nameSeriesTurn(key));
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

const EX_DAYS_TTL = 30 * 60_000;
/** How many of the newest saved days the exchange is asked about again. */
const RECHECKED_DAYS = 3;
const rememberExDays = createCache<Map<string, ExDay[]>>(20);

/**
 * The last day from `from` on that changed all of the older prices of a stock: it went ex-dividend,
 * or came back from a capital reduction, another par value or a split. That there was none at all
 * is not kept: the exchange may just not have it yet. An exchange is asked by one chart at a time.
 */
const findExDay = async (
  { id, sourceSymbol }: Instrument,
  from: number,
): Promise<{ closeBefore: number | null; time: number } | undefined> => {
  const exchange = sourceSymbol.endsWith('.TWO') ? 'tpex' : 'twse';
  const range = { from: toDate(from), to: getTaipeiDate() };
  if (range.from > range.to) {
    return undefined;
  }
  const days = await takeTurn(`ex-days|${exchange}`, () =>
    rememberExDays(
      `${exchange}|${range.from}|${range.to}`,
      ({ size }) => (size > 0 ? EX_DAYS_TTL : 0),
      () => fetchExDays(exchange, range),
    ),
  );
  const own = days.get(id) ?? [];
  const date = own
    .map((day) => day.date)
    .toSorted()
    .at(-1);
  if (!date) {
    return undefined;
  }
  // Of several on one day, all know the same price before it, but one may not say it.
  const priced = own.find((day) => day.date === date && day.closeBefore !== null);
  return { closeBefore: priced?.closeBefore ?? null, time: Date.parse(date) };
};

interface Renewal {
  bars: Bar[];
  /** Whether they take the place of all that is known, instead of adding to it. */
  isWhole: boolean;
}

/**
 * What a saved series of adjusted prices lacks. Around a day that changes the older prices the
 * source is asked for all of it, and nothing is taken until its last bar before that day is off the
 * price that the exchange says it closed at: bars from before and after that do not go together.
 * That the source answers as it did before tells nothing, as it does so both before and after it has
 * worked the change in. A day that was saved already is looked at again for a while, as the exchange
 * may have listed it late.
 */
const renewSaved = async (
  key: SeriesKey,
  { newest, source }: SeriesState,
  instrument: Instrument,
): Promise<Renewal> => {
  const name = nameSeriesTurn(key);
  const query = { instrument, isAdjusted: true };
  const recent = await savedStore.read(key, { countBack: RECHECKED_DAYS + 1 });
  const exDay = await findExDay(instrument, (recent.at(-RECHECKED_DAYS) ?? recent[0]).time);
  if (!exDay) {
    unadjusted.delete(name);
    const bars = await fetchDays(source, query, newest + DAY);
    return { bars: keepFinalBars(bars, source), isWhole: false };
  }

  const nothing = { bars: [], isWhole: false };
  const { closeBefore, time: exDate } = exDay;
  const known = unadjusted.get(name);
  const count = known?.exDate === exDate ? known.count : 0;
  if (count >= MOST_UNADJUSTED) {
    return nothing;
  }
  const bars = keepFinalBars(await fetchDays(source, query), source);
  if (!bars.some(({ time }) => time >= exDate)) {
    // The day itself is not out yet, so there is no telling.
    return nothing;
  }
  const dayBefore = bars.findLast(({ time }) => time < exDate);
  const isAdjusted =
    dayBefore !== undefined && closeBefore !== null && !isSamePrice(dayBefore.close, closeBefore);
  const saved = recent.findLast(({ time }) => time < exDate);
  const now = bars.find(({ time }) => time === saved?.time);
  if (!isAdjusted || !saved || !now) {
    unadjusted.set(name, { count: count + 1, exDate });
    return nothing;
  }
  unadjusted.delete(name);
  return isSamePrice(saved.close, now.close)
    ? { bars: bars.filter(({ time }) => time > newest), isWhole: false }
    : { bars, isWhole: true };
};

/** What a series lacks that is only held, or not adjusted. */
const renewOther = async (
  { newest, source }: SeriesState,
  query: Pick<DailyQuery, 'instrument' | 'isAdjusted'>,
): Promise<Renewal> => {
  const { instrument, isAdjusted } = query;
  if (
    isAdjusted &&
    instrument.type !== 'index' &&
    (await findExDay(instrument, newest + DAY)) !== undefined
  ) {
    const bars = keepFinalBars(await fetchDays(source, query), source);
    if (bars.length > 0) {
      return { bars, isWhole: true };
    }
  }
  const bars = await fetchDays(source, query, newest + DAY);
  return { bars: keepFinalBars(bars, source), isWhole: false };
};

/**
 * Gets an index again, whole, from the best source once that is another than the one it is from:
 * accuracy comes before how far back it goes. While the best one fails, what is known stays. It is
 * never given up for Yahoo, which is the best only where there is no key.
 */
const upgradeIndex = async (
  store: BarStore,
  best: BarSource,
  known: BarSource,
  { instrument, isAdjusted }: Pick<DailyQuery, 'instrument' | 'isAdjusted'>,
): Promise<boolean> => {
  const key = { isAdjusted, symbol: instrument.id };
  const name = `${best}|${nameSeriesTurn(key)}`;
  if (best === known || best === 'yahoo' || Date.now() < (restUntil.get(name) ?? 0)) {
    return false;
  }
  const checkedAt = Date.now();
  try {
    const bars = keepFinalBars(await fetchDays(best, { instrument, isAdjusted }), best);
    if (bars.length > 0) {
      await store.replace(key, { bars, checkedAt, source: best });
      complete.delete(name);
      complete.delete(`${known}|${nameSeriesTurn(key)}`);
      return true;
    }
  } catch (error) {
    console.error(`Daily bars of ${instrument.id} from ${best} failed:`, error);
  }
  restUntil.set(name, Date.now() + FAILURE_REST);
  return false;
};

/** Asks the best of `sources` for what `store` lacks. */
const updateStore = async (
  store: BarStore,
  sources: BarSource[],
  { instrument, isAdjusted }: Pick<DailyQuery, 'instrument' | 'isAdjusted'>,
): Promise<void> => {
  const key = { isAdjusted, symbol: instrument.id };
  const state = await store.readState(key);
  if (
    state &&
    instrument.type === 'index' &&
    (await upgradeIndex(store, sources[0], state.source, { instrument, isAdjusted }))
  ) {
    return;
  }
  if (state && isSeriesCurrent(state)) {
    return;
  }
  const checkedAt = Date.now();
  if (state) {
    const { source: known } = state;
    const name = `${known}|${nameSeriesTurn(key)}`;
    if (checkedAt < (restUntil.get(name) ?? 0)) {
      return;
    }
    let renewal: Renewal;
    try {
      renewal =
        store === savedStore && isAdjusted && instrument.type !== 'index'
          ? await renewSaved(key, state, instrument)
          : await renewOther(state, { instrument, isAdjusted });
    } catch (error) {
      if (error instanceof SourceRefusal) {
        throw error;
      }
      // What is known can still be shown. The source did not answer, so it does not count as asked.
      console.error(`New days of ${instrument.id} failed:`, error);
      restUntil.set(name, Date.now() + FAILURE_REST);
      return;
    }
    const series = { bars: renewal.bars, checkedAt, source: known };
    if (renewal.isWhole) {
      await store.replace(key, series);
      complete.delete(name);
    } else {
      await store.append(key, series);
    }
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
      isAwaitingAdjustment: (store === savedStore && isAwaitingAdjustment(key)) || undefined,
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
