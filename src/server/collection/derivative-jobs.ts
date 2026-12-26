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
import { FinMindLimitError } from '../../market/finmind.ts';
import {
  FUTURES_PRODUCT_CODES,
  FUTURES_PRODUCTS,
  type FuturesProduct,
} from '../../market/taiwan-futures.ts';
import { takeTurn } from '../turns.ts';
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
  /** Whether a night session follows the day's figures, for which it is read again. */
  hasNight?: boolean;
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
/** How often a series with a night session is read again once it is up to date, in hours. */
const NIGHT_CHECK = 6;
const OPTION_DAYS_KEPT = 15;
/** How long a report is left alone once it had nothing new, or could not be read. */
const UNPUBLISHED_REST = 60 * 60_000;
const FAILURE_REST = 60_000;

const getNewestDate = (rows: Dated[]): string | undefined =>
  rows.reduce<string | undefined>(
    (newest, { date }) => (newest === undefined || date > newest ? date : newest),
    undefined,
  );

const findSeriesJob = async <Row extends Dated>(
  { fetch, from, hasNight = false, insert, isDayOver = () => true, report }: Series<Row>,
  dueDate: string,
): Promise<CollectionJob | undefined> => {
  const last = await findLastCollection(report);
  if (last && last.date >= dueDate && !(hasNight && isOlderThan(last, NIGHT_CHECK))) {
    return undefined;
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
  return { key: `${report}|${start}`, run };
};

const findListJob = async <Row extends Dated>(
  { fetch, insert, report }: DailyList<Row>,
  dueDate: string,
): Promise<CollectionJob | undefined> => {
  const last = await findLastCollection(report);
  if (last && last.date >= dueDate) {
    return undefined;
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
  return { key: `${report}|${dueDate}`, run };
};

type PositionProduct = FuturesProduct | typeof OPTION_PRODUCT;

export type DerivativeReport =
  | `futures-${FuturesProduct}`
  | `positions-${PositionProduct}`
  | 'large-traders'
  | 'options'
  | 'put-call-ratio';

const findFuturesJob = async (product: FuturesProduct): Promise<CollectionJob | undefined> =>
  findSeriesJob(
    {
      fetch: (from, to) => fetchFuturesPrices(product, from, to),
      from: FUTURES_PRODUCTS[product].from,
      hasNight: true,
      insert: (transaction, rows) =>
        transaction.insert(futuresPrice).values(rows).onConflictDoNothing(),
      isDayOver: ({ session }) => session === 'day',
      report: `futures-${product}`,
    },
    await findDueDate(FINMIND_PUBLISHES),
  );

const findPositionsJob = async (product: PositionProduct): Promise<CollectionJob | undefined> =>
  findSeriesJob(
    {
      fetch: (from, to) => fetchInstitutionPositions(product, from, to),
      from: POSITIONS_FROM,
      insert: (transaction, rows) =>
        transaction.insert(institutionPosition).values(rows).onConflictDoNothing(),
      report: `positions-${product}`,
    },
    await findDueDate(FINMIND_PUBLISHES),
  );

const findOptionsJob = async (): Promise<CollectionJob | undefined> =>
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
    await findDueDate(EXCHANGE_PUBLISHES),
  );

const findLargeTradersJob = async (): Promise<CollectionJob | undefined> =>
  findListJob(
    {
      fetch: fetchLargeTraders,
      insert: (transaction, rows) =>
        transaction.insert(largeTraderPosition).values(rows).onConflictDoNothing(),
      report: 'large-traders',
    },
    await findDueDate(EXCHANGE_PUBLISHES),
  );

const findRatiosJob = async (): Promise<CollectionJob | undefined> =>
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
    await findDueDate(EXCHANGE_PUBLISHES),
  );

const findJob = (report: DerivativeReport): Promise<CollectionJob | undefined> => {
  switch (report) {
    case 'large-traders':
      return findLargeTradersJob();
    case 'options':
      return findOptionsJob();
    case 'put-call-ratio':
      return findRatiosJob();
    default: {
      const [kind, product] = report.split('-');
      return kind === 'futures'
        ? findFuturesJob(product as FuturesProduct)
        : findPositionsJob(product as PositionProduct);
    }
  }
};

/** When each report may be asked for again, while the server runs. */
const restUntil = new Map<DerivativeReport, number>();

const catchUpReport = (report: DerivativeReport): Promise<boolean> =>
  takeTurn(report, async () => {
    while (Date.now() >= (restUntil.get(report) ?? 0)) {
      const job = await findJob(report);
      if (!job) {
        return false;
      }
      try {
        if (!(await job.run())) {
          restUntil.set(report, Date.now() + UNPUBLISHED_REST);
        }
      } catch (error) {
        if (error instanceof FinMindLimitError) {
          return true;
        }
        console.error(`Bringing ${report} up to date failed:`, error);
        restUntil.set(report, Date.now() + FAILURE_REST);
      }
    }
    return false;
  });

/**
 * Stores the days missing of reports on futures and options, for what is about to show them. The
 * answer is whether FinMind has no requests left, which leaves the days stored before.
 */
export const catchUpDerivatives = async (...reports: DerivativeReport[]): Promise<boolean> =>
  (await Promise.all(reports.map(catchUpReport))).includes(true);

export const FUTURES_REPORTS = FUTURES_PRODUCT_CODES.map(
  (product): DerivativeReport => `futures-${product}`,
);
