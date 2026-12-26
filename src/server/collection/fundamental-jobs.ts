import { db, eq, sql } from 'void/db';
import { holderDistribution, instrument, monthlyRevenue, valuation } from '../../../db/schema.ts';
import type { TaiwanExchange } from '../../market/daily-reports.ts';
import {
  fetchHolderDistributions,
  fetchRevenues,
  fetchValuations,
} from '../../market/fundamentals.ts';
import {
  findLastCollection,
  insertInParts,
  isOlderThan,
  saveReport,
  type CollectionJob,
} from './jobs.ts';

/** How long before a list that changes on no set day is read again, in hours. */
const LIST_AGE = 12;
const HOLDERS_REPORT = 'tdcc-holders';
/** The custodian's week ends on a Friday, and is out on the Saturday of the week after. */
const NEXT_WEEK = 8 * 24 * 60 * 60_000;

const collectValuations = async (
  exchange: TaiwanExchange,
  report: string,
  date: string,
): Promise<boolean> => {
  const rows = await fetchValuations(exchange, date);
  if (rows.length === 0) {
    return false;
  }
  await saveReport({ date, report, rowCount: rows.length }, (transaction) =>
    transaction
      .insert(valuation)
      .values(rows.map((row) => ({ ...row, date })))
      .onConflictDoUpdate({
        set: {
          date: sql`excluded.date`,
          dividendYield: sql`excluded.dividend_yield`,
          pbRatio: sql`excluded.pb_ratio`,
          peRatio: sql`excluded.pe_ratio`,
        },
        target: valuation.symbol,
      }),
  );
  return true;
};

const collectRevenues = async (exchange: TaiwanExchange, report: string): Promise<boolean> => {
  const rows = await fetchRevenues(exchange);
  if (rows.length === 0) {
    return false;
  }
  const newest = rows.reduce((month, row) => (row.month > month ? row.month : month), '');
  await saveReport({ date: newest, report, rowCount: rows.length }, (transaction) =>
    transaction
      .insert(monthlyRevenue)
      .values(rows)
      .onConflictDoUpdate({
        set: {
          changeCumulative: sql`excluded.change_cumulative`,
          changeMonth: sql`excluded.change_month`,
          changeYear: sql`excluded.change_year`,
          industry: sql`excluded.industry`,
          revenue: sql`excluded.revenue`,
        },
        target: [monthlyRevenue.symbol, monthlyRevenue.month],
      }),
  );
  return true;
};

const collectHolders = async (): Promise<boolean> => {
  const [rows, instruments] = await Promise.all([
    fetchHolderDistributions(),
    db.select({ id: instrument.id }).from(instrument).where(eq(instrument.market, 'tw')),
  ]);
  const known = new Set(instruments.map(({ id }) => id));
  const kept = rows.filter(({ symbol }) => known.has(symbol));
  if (kept.length === 0) {
    return false;
  }
  await saveReport(
    { date: kept[0].date, report: HOLDERS_REPORT, rowCount: kept.length },
    (transaction) =>
      insertInParts(kept, (part) =>
        transaction.insert(holderDistribution).values(part).onConflictDoNothing(),
      ),
  );
  return true;
};

/**
 * The ratios of the newest day with prices, and the revenue reported so far this month. Both are
 * read again if that was last done before `since`.
 */
export const findFundamentalJobs = async (
  exchange: TaiwanExchange,
  since: number,
): Promise<CollectionJob[]> => {
  const revenueReport = `${exchange}-revenue`;
  const valuationReport = `${exchange}-valuation`;
  const [prices, ratios, revenues] = await Promise.all(
    [`${exchange}-price`, valuationReport, revenueReport].map(findLastCollection),
  );
  const jobs: CollectionJob[] = [];
  if (prices && (!ratios || prices.date > ratios.date || ratios.collectedAt < since)) {
    jobs.push({
      key: `valuation|${prices.date}`,
      run: () => collectValuations(exchange, valuationReport, prices.date),
    });
  }
  if (!revenues || revenues.collectedAt < since || isOlderThan(revenues, LIST_AGE)) {
    jobs.push({ key: 'revenue', run: () => collectRevenues(exchange, revenueReport) });
  }
  return jobs;
};

/** The custodian only has the newest week, so each one missed is lost. */
export const findHolderJobs = async (since: number): Promise<CollectionJob[]> => {
  const last = await findLastCollection(HOLDERS_REPORT);
  const isDue =
    !last ||
    last.collectedAt < since ||
    (Date.now() >= Date.parse(last.date) + NEXT_WEEK && isOlderThan(last, LIST_AGE));
  return isDue ? [{ key: 'holders', run: collectHolders }] : [];
};
