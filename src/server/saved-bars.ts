import { and, db, desc, eq, lte, max } from 'void/db';
import { quote, savedBar, savedSeries } from '../../db/schema.ts';
import type { DayQuote, SeriesState } from '../market/daily-series.ts';
import type { Bar, BarSource } from '../market/types.ts';
import { insertInParts, type Transaction } from './collection/jobs.ts';

export interface SeriesKey {
  isAdjusted: boolean;
  symbol: string;
}

export interface BarRange {
  before?: number;
  countBack: number;
}

export interface NewBars {
  bars: Bar[];
  checkedAt: number;
  source: BarSource;
}

const toDate = (time: number): string => new Date(time).toISOString().slice(0, 10);

const matchSeries = ({ isAdjusted, symbol }: SeriesKey) =>
  and(eq(savedSeries.symbol, symbol), eq(savedSeries.isAdjusted, isAdjusted));

const matchBars = ({ isAdjusted, symbol }: SeriesKey) =>
  and(eq(savedBar.symbol, symbol), eq(savedBar.isAdjusted, isAdjusted));

const insertBars = (transaction: Transaction, key: SeriesKey, bars: Bar[]): Promise<void> =>
  insertInParts(bars, (part) =>
    transaction
      .insert(savedBar)
      .values(part.map(({ time, ...prices }) => ({ ...prices, ...key, date: toDate(time) })))
      .onConflictDoNothing(),
  );

export const readDayQuote = async (symbol: string): Promise<DayQuote | undefined> => {
  const [row] = await db.select().from(quote).where(eq(quote.id, symbol));
  if (!row || row.last === null || row.time === null) {
    return undefined;
  }
  const { high, isMarketClosed, last, low, open, time, volume } = row;
  return { high, isMarketClosed: isMarketClosed === true, last, low, open, time, volume };
};

export const readSavedState = async (key: SeriesKey): Promise<SeriesState | undefined> => {
  const [[series], [{ newest }]] = await Promise.all([
    db.select().from(savedSeries).where(matchSeries(key)),
    db
      .select({ newest: max(savedBar.date) })
      .from(savedBar)
      .where(matchBars(key)),
  ]);
  return series && newest
    ? { checkedAt: series.checkedAt, newest: Date.parse(newest), source: series.source }
    : undefined;
};

export const readSavedBars = async (
  key: SeriesKey,
  { before, countBack }: BarRange,
): Promise<Bar[]> => {
  // A bar stands at 00:00 UTC, so the day that `before` falls within is an older one too.
  const isOlder = before === undefined ? undefined : lte(savedBar.date, toDate(before - 1));
  const rows = await db
    .select()
    .from(savedBar)
    .where(and(matchBars(key), isOlder))
    .orderBy(desc(savedBar.date))
    .limit(countBack);
  return rows.toReversed().map(({ close, date, high, low, open, volume }) => ({
    close,
    high,
    low,
    open,
    time: Date.parse(date),
    volume,
  }));
};

/** Adds the days that came since, and notes when the source was asked. */
export const appendSavedBars = (key: SeriesKey, { bars, checkedAt }: NewBars): Promise<void> =>
  db.transaction(async (transaction) => {
    await transaction.update(savedSeries).set({ checkedAt }).where(matchSeries(key));
    await insertBars(transaction, key, bars);
  });

/** Puts a whole series in the place of what was there, or leaves it as it was when that fails. */
export const replaceSavedBars = (
  key: SeriesKey,
  { bars, checkedAt, source }: NewBars,
): Promise<void> =>
  db.transaction(async (transaction) => {
    await transaction.delete(savedSeries).where(matchSeries(key));
    await transaction.insert(savedSeries).values({ ...key, checkedAt, source });
    await insertBars(transaction, key, bars);
  });
