import { lt, sql } from 'void/db';
import {
  futuresPrice,
  institutionPosition,
  largeTraderPosition,
  optionPrice,
  putCallRatio,
} from '../../../db/schema.ts';
import {
  fetchFuturesPrices,
  fetchInstitutionPositions,
  fetchLargeTraders,
  fetchOptionPrices,
  fetchPutCallRatios,
  OPTION_PRODUCT,
} from '../../market/derivatives.ts';
import { FUTURES_PRODUCT_CODES, FUTURES_PRODUCTS } from '../../market/taiwan-futures.ts';
import {
  addDays,
  findDueDate,
  findLastCollection,
  insertInParts,
  isOlderThan,
  saveReport,
  type CollectionJob,
  type Transaction,
} from './jobs.ts';

interface Dated {
  date: string;
}

/** A series read from where it was left, a year at a time while it is far behind. */
interface Series<Row extends Dated> {
  fetch: (from: string, to: string) => Promise<Row[]>;
  from: string;
  insert: (transaction: Transaction, rows: Row[]) => Promise<unknown>;
  /** Whether a row means its day is over; without it, any row does. */
  isDayOver?: (row: Row) => boolean;
  report: string;
}

/** A list that only holds the newest day, or the last few. */
interface DailyList<Row extends Dated> {
  fetch: () => Promise<Row[]>;
  insert: (transaction: Transaction, rows: Row[], date: string) => Promise<unknown>;
  report: string;
}

/** When the sources have the day's figures, Taiwan time. */
const EXCHANGE_PUBLISHES = '15:30';
const FINMIND_PUBLISHES = '16:30';
const POSITIONS_FROM = '2018-06-05';
const YEAR = 365;
/** How often a series that is up to date is read again for the night session, in hours. */
const NIGHT_CHECK = 6;
const OPTION_DAYS_KEPT = 15;

const getNewestDate = (rows: Dated[]): string | undefined =>
  rows.reduce<string | undefined>(
    (newest, { date }) => (newest === undefined || date > newest ? date : newest),
    undefined,
  );

const findSeriesJob = async <Row extends Dated>(
  { fetch, from, insert, isDayOver = () => true, report }: Series<Row>,
  dueDate: string,
): Promise<CollectionJob[]> => {
  const last = await findLastCollection(report);
  if (last && last.date >= dueDate && !isOlderThan(last, NIGHT_CHECK)) {
    return [];
  }
  const start = last ? addDays(last.date, 1) : from;
  const end = addDays(start, YEAR);
  const isCatchingUp = end < dueDate;
  const run = async (): Promise<boolean> => {
    const rows = await fetch(start, isCatchingUp ? end : addDays(dueDate, YEAR));
    const reached = isCatchingUp ? end : (getNewestDate(rows.filter(isDayOver)) ?? last?.date);
    if (!reached) {
      return false;
    }
    await saveReport({ date: reached, report, rowCount: Math.max(rows.length, 1) }, (transaction) =>
      insertInParts(rows, (part) => insert(transaction, part)),
    );
    return reached >= dueDate || isCatchingUp;
  };
  return [{ key: `${report}|${start}`, run }];
};

const findListJob = async <Row extends Dated>(
  { fetch, insert, report }: DailyList<Row>,
  dueDate: string,
): Promise<CollectionJob[]> => {
  const last = await findLastCollection(report);
  if (last && last.date >= dueDate) {
    return [];
  }
  const run = async (): Promise<boolean> => {
    const rows = await fetch();
    const date = getNewestDate(rows);
    if (!date) {
      return false;
    }
    if (date !== last?.date) {
      await saveReport({ date, report, rowCount: rows.length }, (transaction) =>
        insertInParts(rows, (part) => insert(transaction, part, date)),
      );
    }
    return date >= dueDate;
  };
  return [{ key: `${report}|${dueDate}`, run }];
};

/** Futures by contract, and what the institutions hold of them and of the options. */
export const findSeriesJobs = async (): Promise<CollectionJob[]> => {
  const dueDate = await findDueDate(FINMIND_PUBLISHES);
  const jobs = await Promise.all([
    ...FUTURES_PRODUCT_CODES.map((product) =>
      findSeriesJob(
        {
          fetch: (from, to) => fetchFuturesPrices(product, from, to),
          from: FUTURES_PRODUCTS[product].from,
          insert: (transaction, rows) =>
            transaction.insert(futuresPrice).values(rows).onConflictDoNothing(),
          isDayOver: ({ session }) => session === 'day',
          report: `futures-${product}`,
        },
        dueDate,
      ),
    ),
    ...[...FUTURES_PRODUCT_CODES, OPTION_PRODUCT].map((product) =>
      findSeriesJob(
        {
          fetch: (from, to) => fetchInstitutionPositions(product, from, to),
          from: POSITIONS_FROM,
          insert: (transaction, rows) =>
            transaction.insert(institutionPosition).values(rows).onConflictDoNothing(),
          report: `positions-${product}`,
        },
        dueDate,
      ),
    ),
  ]);
  return jobs.flat();
};

/** What the futures exchange only has of its newest day: options, and who holds the most. */
export const findDerivativeListJobs = async (): Promise<CollectionJob[]> => {
  const dueDate = await findDueDate(EXCHANGE_PUBLISHES);
  const jobs = await Promise.all([
    findListJob(
      {
        fetch: fetchOptionPrices,
        insert: async (transaction, rows, date) => {
          await transaction
            .delete(optionPrice)
            .where(lt(optionPrice.date, addDays(date, -OPTION_DAYS_KEPT)));
          await transaction.insert(optionPrice).values(rows).onConflictDoNothing();
        },
        report: 'options',
      },
      dueDate,
    ),
    findListJob(
      {
        fetch: fetchLargeTraders,
        insert: (transaction, rows) =>
          transaction.insert(largeTraderPosition).values(rows).onConflictDoNothing(),
        report: 'large-traders',
      },
      dueDate,
    ),
    findListJob(
      {
        fetch: fetchPutCallRatios,
        insert: (transaction, rows) =>
          transaction
            .insert(putCallRatio)
            .values(rows)
            .onConflictDoUpdate({
              set: {
                callOpenInterest: sql`excluded.call_open_interest`,
                callVolume: sql`excluded.call_volume`,
                putOpenInterest: sql`excluded.put_open_interest`,
                putVolume: sql`excluded.put_volume`,
              },
              target: putCallRatio.date,
            }),
        report: 'put-call-ratio',
      },
      dueDate,
    ),
  ]);
  return jobs.flat();
};
