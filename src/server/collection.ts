import { db, sql } from 'void/db';
import {
  collection,
  dailyPrice,
  institutionFlow,
  marginBalance,
  priceAdjustment,
} from '../../db/schema.ts';
import {
  fetchFlows,
  fetchMargins,
  fetchPrices,
  type TaiwanExchange,
} from '../market/daily-reports.ts';
import { fetchAdjustments } from '../market/price-adjustments.ts';
import { queryRows } from './query.ts';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The price report comes first: a day without one was a holiday. */
const DAILY_REPORTS = ['price', 'institution', 'margin'] as const;

type DailyReport = (typeof DAILY_REPORTS)[number];

interface DailyJob {
  date: string;
  kind: DailyReport;
}

interface AdjustmentJob {
  /** The first day of the month it covers. */
  date: string;
  kind: 'adjustments';
}

export type ReportJob = AdjustmentJob | DailyJob;

interface LoadedReport {
  insert: (transaction: Transaction) => Promise<unknown>;
  rowCount: number;
}

const HISTORY_YEARS = 2;
const PAUSE = 3000;

const pause = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, PAUSE));

/** The date in Taiwan, as `2026-12-24`. */
export const getTaiwanDate = (now = Date.now()): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(now);

export const getHistoryStart = (today: string): string => {
  const start = `${Number(today.slice(0, 4)) - HISTORY_YEARS}${today.slice(4)}`;
  return start.endsWith('-02-29') ? start.replace('-29', '-28') : start;
};

const getReportName = (exchange: TaiwanExchange, kind: ReportJob['kind']): string =>
  `${exchange}-${kind}`;

/** The newest weekdays whose reports are not in yet, with how many reports are missing in all. */
const findMissingDays = async (
  exchange: TaiwanExchange,
  today: string,
  limit: number,
): Promise<{ jobs: DailyJob[]; total: number }> => {
  const names = DAILY_REPORTS.map((kind) => getReportName(exchange, kind));
  const rows = await queryRows<{ date: string; position: number; total: number }>(sql`
    select day::date::text as date, report.position::int as position, count(*) over ()::int as total
    from generate_series(${getHistoryStart(today)}::date, ${today}::date, interval '1 day') as day
    cross join unnest(${sql.param(names)}::text[]) with ordinality as report (name, position)
    where extract(isodow from day) < 6
      and not exists (
        select from ${collection}
        where ${collection.report} = report.name and ${collection.date} = day::date
      )
    order by day desc, report.position
    limit ${limit}
  `);
  return {
    jobs: rows.map(({ date, position }) => ({ date, kind: DAILY_REPORTS[position - 1] })),
    total: rows.at(0)?.total ?? 0,
  };
};

/** The months not read since they ended; the current one is read again every day. */
const findMissingMonths = async (
  exchange: TaiwanExchange,
  today: string,
): Promise<AdjustmentJob[]> => {
  const rows = await queryRows<{ date: string }>(sql`
    select month::date::text as date
    from generate_series(
      date_trunc('month', ${getHistoryStart(today)}::date), ${today}::date, interval '1 month'
    ) as month
    where not exists (
      select from ${collection}
      where ${collection.report} = ${getReportName(exchange, 'adjustments')}
        and ${collection.date} = month::date
        and (${collection.collectedAt} at time zone 'Asia/Taipei')::date
          >= least(${today}::date, (month + interval '1 month')::date)
    )
    order by month desc
  `);
  return rows.map(({ date }) => ({ date, kind: 'adjustments' }));
};

/** What an exchange still owes, in the order to ask for it. */
export const findJobs = async (
  exchange: TaiwanExchange,
  today = getTaiwanDate(),
): Promise<ReportJob[]> => {
  const [days, months] = await Promise.all([
    findMissingDays(exchange, today, 20),
    findMissingMonths(exchange, today),
  ]);
  const thisMonth = `${today.slice(0, 7)}-01`;
  return [
    ...days.jobs.filter(({ date }) => date >= thisMonth),
    ...months,
    ...days.jobs.filter(({ date }) => date < thisMonth),
  ];
};

/** How many daily reports of both exchanges are still missing. */
export const countMissingReports = async (today = getTaiwanDate()): Promise<number> => {
  const [twse, tpex] = await Promise.all([
    findMissingDays('twse', today, 1),
    findMissingDays('tpex', today, 1),
  ]);
  return twse.total + tpex.total;
};

const markCollected = async (
  transaction: Transaction,
  marks: (typeof collection.$inferInsert)[],
): Promise<void> => {
  await transaction
    .insert(collection)
    .values(marks)
    .onConflictDoUpdate({
      set: { collectedAt: sql`now()`, rowCount: sql`excluded.row_count` },
      target: [collection.report, collection.date],
    });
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
        transaction.insert(institutionFlow).values(rows).onConflictDoNothing(),
      rowCount: rows.length,
    };
  },
  async margin(exchange, date) {
    const rows = addDate(await fetchMargins(exchange, date), date);
    return {
      insert: (transaction) => transaction.insert(marginBalance).values(rows).onConflictDoNothing(),
      rowCount: rows.length,
    };
  },
  async price(exchange, date) {
    const rows = addDate(await fetchPrices(exchange, date), date);
    return {
      insert: (transaction) => transaction.insert(dailyPrice).values(rows).onConflictDoNothing(),
      rowCount: rows.length,
    };
  },
};

const collectDay = async (
  exchange: TaiwanExchange,
  { date, kind }: DailyJob,
  today: string,
): Promise<boolean> => {
  const { insert, rowCount } = await LOADERS[kind](exchange, date);
  if (rowCount > 0) {
    await db.transaction(async (transaction) => {
      await insert(transaction);
      await markCollected(transaction, [{ date, report: getReportName(exchange, kind), rowCount }]);
    });
    return true;
  }
  if (kind !== 'price' || date === today) {
    return false;
  }
  await db.transaction((transaction) =>
    markCollected(
      transaction,
      DAILY_REPORTS.map((report) => ({ date, report: getReportName(exchange, report), rowCount })),
    ),
  );
  return true;
};

const collectMonth = async (
  exchange: TaiwanExchange,
  { date, kind }: AdjustmentJob,
  today: string,
): Promise<void> => {
  const [year, month] = date.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  const rows = await fetchAdjustments(exchange, date, lastDay < today ? lastDay : today, pause);
  await db.transaction(async (transaction) => {
    if (rows.length > 0) {
      await transaction
        .insert(priceAdjustment)
        .values(rows)
        .onConflictDoUpdate({
          set: { factor: sql`excluded.factor` },
          target: [priceAdjustment.symbol, priceAdjustment.date, priceAdjustment.reason],
        });
    }
    await markCollected(transaction, [
      { date, report: getReportName(exchange, kind), rowCount: rows.length },
    ]);
  });
};

/** Runs one job. The answer is false when the exchange has not published the report yet. */
export const runJob = async (
  exchange: TaiwanExchange,
  job: ReportJob,
  today = getTaiwanDate(),
): Promise<boolean> => {
  if (job.kind !== 'adjustments') {
    return collectDay(exchange, job, today);
  }
  await collectMonth(exchange, job, today);
  return true;
};
