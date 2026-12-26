import { db, sql } from 'void/db';
import { collection } from '../../../db/schema.ts';
import { queryRows } from '../query.ts';

export type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface CollectionJob {
  /** Tells it apart from the others of its lane. */
  key: string;
  /** Does it. The answer is false when the source has not published what it asks for yet. */
  run: () => Promise<boolean>;
}

export interface CollectionMark {
  date: string;
  report: string;
  rowCount: number;
}

interface LastCollection {
  collectedAt: number;
  date: string;
}

const HOUR = 3_600_000;
/** A statement takes 65,535 values at most. */
const ROWS_AT_ONCE = 2000;
/** Longer than any break of the market, the lunar new year's included. */
const LOOKBACK_DAYS = 20;

/** The date in Taiwan, as `2026-12-24`. */
export const getTaiwanDate = (now = Date.now()): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(now);

/** The time of day in Taiwan, as `14:30:00`. */
export const getTaiwanClock = (now = Date.now()): string =>
  new Date(now).toLocaleTimeString('en-GB', { timeZone: 'Asia/Taipei' });

export const addDays = (date: string, days: number): string =>
  new Date(Date.parse(date) + days * 24 * HOUR).toISOString().slice(0, 10);

export const markCollected = async (
  transaction: Transaction,
  marks: CollectionMark[],
): Promise<void> => {
  await transaction
    .insert(collection)
    .values(marks)
    .onConflictDoUpdate({
      set: { collectedAt: sql`now()`, rowCount: sql`excluded.row_count` },
      target: [collection.report, collection.date],
    });
};

/** Stores a report and notes that it is in, or neither. */
export const saveReport = (
  mark: CollectionMark,
  insert: (transaction: Transaction) => Promise<unknown>,
): Promise<void> =>
  db.transaction(async (transaction) => {
    await insert(transaction);
    await markCollected(transaction, [mark]);
  });

/** Calls `insert` with as many rows at a time as a statement takes. */
export const insertInParts = async <Row>(
  rows: Row[],
  insert: (part: Row[]) => Promise<unknown>,
): Promise<void> => {
  for (let start = 0; start < rows.length; start += ROWS_AT_ONCE) {
    await insert(rows.slice(start, start + ROWS_AT_ONCE));
  }
};

/** The newest day a report was collected for, leaving out days without anything in it. */
export const findLastCollection = async (report: string): Promise<LastCollection | undefined> => {
  const [last] = await queryRows<LastCollection>(sql`
    select date::text as date, extract(epoch from collected_at)::float8 * 1000 as "collectedAt"
    from ${collection}
    where report = ${report} and row_count > 0
    order by date desc
    limit 1
  `);
  return last;
};

export const isOlderThan = (last: LastCollection | undefined, hours: number): boolean =>
  !last || Date.now() - last.collectedAt > hours * HOUR;

/** The newest trading day whose reports are due, when they come out at `publishedAt` Taiwan time. */
export const findDueDate = async (publishedAt: string, now = Date.now()): Promise<string> => {
  const today = getTaiwanDate(now);
  const last = getTaiwanClock(now) >= publishedAt ? today : addDays(today, -1);
  const [{ date }] = await queryRows<{ date: string }>(sql`
    select max(day)::date::text as date
    from generate_series(
      ${addDays(last, -LOOKBACK_DAYS)}::date, ${last}::date, interval '1 day'
    ) as day
    where extract(isodow from day) < 6
      and not exists (
        select from ${collection}
        where report = 'twse-price' and row_count = 0 and date = day::date
      )
  `);
  return date;
};
