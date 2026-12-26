import { db, sql } from 'void/db';
import { collection, dailyPrice, institutionFlow, marginBalance } from '../../../db/schema.ts';
import {
  fetchFlows,
  fetchMargins,
  fetchPrices,
  type TaiwanExchange,
} from '../../market/daily-reports.ts';
import { queryRows } from '../query.ts';
import { CHIP_DAYS } from '../screening.ts';
import {
  addDays,
  getTaiwanClock,
  getTaiwanDate,
  markCollected,
  saveReport,
  type CollectionJob,
  type Transaction,
} from './jobs.ts';

/** The price report comes first: a day without one was a holiday. */
const DAILY_REPORTS = ['price', 'institution', 'margin'] as const;

type DailyReport = (typeof DAILY_REPORTS)[number];

/** The exchanges seen to have no prices of a past day that is not known to be a holiday. */
export type EmptyDays = Record<string, TaiwanExchange[]>;

interface DailyJob {
  date: string;
  kind: DailyReport;
}

interface LoadedReport {
  insert: (transaction: Transaction) => Promise<unknown>;
  rowCount: number;
}

interface CollectedReport {
  collectedAt: number;
  date: string;
  report: string;
  rowCount: number;
}

/** When both exchanges have the day's report, Taiwan time. */
const PUBLISHED_AT: Record<DailyReport, string> = {
  institution: '16:00',
  margin: '21:30',
  price: '14:30',
};

const getReportName = (exchange: TaiwanExchange, kind: DailyReport): string =>
  `${exchange}-${kind}`;

const isWeekend = (date: string): boolean => [0, 6].includes(new Date(date).getUTCDay());

/**
 * The days whose report is not in, out of the newest `count` trading days up to `last`, the newest
 * first. `rowCounts` has the days that were asked for: one of no rows was a holiday.
 */
export const findMissingDates = (
  rowCounts: ReadonlyMap<string, number>,
  { count, last }: { count: number; last: string },
): string[] => {
  const missing: string[] = [];
  let left = count;
  for (let date = last; left > 0; date = addDays(date, -1)) {
    if (!isWeekend(date) && rowCounts.get(date) !== 0) {
      left -= 1;
      if (!rowCounts.has(date)) {
        missing.push(date);
      }
    }
  }
  return missing;
};

/** The reports the screener lacks. The newest one of each kind counts as missing from before `since`. */
const findDailyJobs = async (
  exchange: TaiwanExchange,
  since: number,
  days: number,
): Promise<DailyJob[]> => {
  const names = DAILY_REPORTS.map((kind) => getReportName(exchange, kind));
  const collected = await queryRows<CollectedReport>(sql`
    select report, date::text as date, row_count as "rowCount",
      extract(epoch from collected_at)::float8 * 1000 as "collectedAt"
    from ${collection}
    where report = any(${sql.param(names)}::text[])
    order by date desc
  `);
  const now = Date.now();
  const today = getTaiwanDate(now);
  const clock = getTaiwanClock(now);

  return DAILY_REPORTS.flatMap((kind) => {
    const name = getReportName(exchange, kind);
    const ofKind = collected.filter(({ report }) => report === name);
    const newest = ofKind.find(({ rowCount }) => rowCount > 0);
    const known = ofKind.filter((item) => item !== newest || item.collectedAt >= since);
    return findMissingDates(new Map(known.map(({ date, rowCount }) => [date, rowCount])), {
      count: { ...CHIP_DAYS, price: days }[kind],
      last: clock >= PUBLISHED_AT[kind] ? today : addDays(today, -1),
    }).map((date) => ({ date, kind }));
  }).toSorted(
    (a, b) =>
      b.date.localeCompare(a.date) || DAILY_REPORTS.indexOf(a.kind) - DAILY_REPORTS.indexOf(b.kind),
  );
};

const addDate = <Row extends object>(rows: Row[], date: string): (Row & { date: string })[] =>
  rows.map((row) => ({ ...row, date }));

const LOADERS: Record<
  DailyReport,
  (exchange: TaiwanExchange, date: string) => Promise<LoadedReport>
> = {
  async institution(exchange, date) {
    const rows = addDate(await fetchFlows(exchange, date), date);
    return {
      insert: (transaction) =>
        transaction
          .insert(institutionFlow)
          .values(rows)
          .onConflictDoUpdate({
            set: {
              dealer: sql`excluded.dealer`,
              foreign: sql`excluded.foreign`,
              trust: sql`excluded.trust`,
            },
            target: [institutionFlow.symbol, institutionFlow.date],
          }),
      rowCount: rows.length,
    };
  },
  async margin(exchange, date) {
    const rows = addDate(await fetchMargins(exchange, date), date);
    return {
      insert: (transaction) =>
        transaction
          .insert(marginBalance)
          .values(rows)
          .onConflictDoUpdate({
            set: {
              margin: sql`excluded.margin`,
              marginLimit: sql`excluded.margin_limit`,
              offset: sql`excluded."offset"`,
              short: sql`excluded.short`,
            },
            target: [marginBalance.symbol, marginBalance.date],
          }),
      rowCount: rows.length,
    };
  },
  async price(exchange, date) {
    const rows = addDate(await fetchPrices(exchange, date), date);
    return {
      insert: (transaction) =>
        transaction
          .insert(dailyPrice)
          .values(rows)
          .onConflictDoUpdate({
            set: {
              close: sql`excluded.close`,
              high: sql`excluded.high`,
              low: sql`excluded.low`,
              open: sql`excluded.open`,
              turnover: sql`excluded.turnover`,
              volume: sql`excluded.volume`,
            },
            target: [dailyPrice.symbol, dailyPrice.date],
          }),
      rowCount: rows.length,
    };
  },
};

/**
 * Notes that `exchange` has no prices of a past day, and marks the day as a holiday of both once the
 * other one was seen to have none either: they keep the same holidays, and an empty table alone can
 * be an answer gone wrong. Each exchange is only asked for its own. Tells whether it was marked.
 */
const noteEmptyDay = async (
  exchange: TaiwanExchange,
  date: string,
  emptyDays: EmptyDays,
): Promise<boolean> => {
  const other: TaiwanExchange = exchange === 'twse' ? 'tpex' : 'twse';
  const names = [exchange, other].flatMap((name) =>
    DAILY_REPORTS.map((kind) => getReportName(name, kind)),
  );
  const seen = new Set([...(emptyDays[date] ?? []), exchange]);
  emptyDays[date] = [...seen];
  const known = await queryRows<Pick<CollectedReport, 'report' | 'rowCount'>>(sql`
    select report, row_count as "rowCount" from ${collection}
    where report = any(${sql.param(names)}::text[]) and date = ${date}
  `);
  const hasTraded = known.some(({ rowCount }) => rowCount > 0);
  const isOtherEmpty =
    seen.has(other) || known.some(({ report }) => report === getReportName(other, 'price'));
  if (hasTraded || !isOtherEmpty) {
    return false;
  }
  await db.transaction((transaction) =>
    markCollected(
      transaction,
      names.map((report) => ({ date, report, rowCount: 0 })),
    ),
  );
  delete emptyDays[date];
  return true;
};

const collectDay = async (
  exchange: TaiwanExchange,
  { date, kind }: DailyJob,
  emptyDays: EmptyDays,
): Promise<boolean> => {
  const { insert, rowCount } = await LOADERS[kind](exchange, date);
  if (rowCount > 0) {
    await saveReport({ date, report: getReportName(exchange, kind), rowCount }, insert);
    if (kind === 'price' && emptyDays[date]) {
      emptyDays[date] = emptyDays[date].filter((name) => name !== exchange);
    }
    return true;
  }
  return kind === 'price' && date !== getTaiwanDate()
    ? noteEmptyDay(exchange, date, emptyDays)
    : false;
};

/**
 * The daily reports an exchange still owes, in the order to ask for them: prices of `days` days. The
 * jobs keep `emptyDays` up to date.
 */
export const findExchangeJobs = async (
  exchange: TaiwanExchange,
  since: number,
  { days, emptyDays }: { days: number; emptyDays: EmptyDays },
): Promise<CollectionJob[]> =>
  (await findDailyJobs(exchange, since, days)).map((job) => ({
    key: `${job.kind}|${job.date}`,
    run: () => collectDay(exchange, job, emptyDays),
  }));
