import { hasChips } from '../market/chips.ts';
import { isSeriesCurrent } from '../market/daily-series.ts';
import { fetchDividendRows, type TaiwanDividendRow } from '../market/taiwan-dividends.ts';
import {
  fetchRevenueMonths,
  fetchStatementItems,
  fetchValuationDays,
  type RevenueMonth,
  type StatementItem,
  type StatementKind,
  type ValuationDay,
} from '../market/taiwan-financials.ts';
import type { Instrument } from '../market/types.ts';
import type { FundamentalKind, ReportAnswer } from '../rpc/report.ts';
import { addDays } from './collection/jobs.ts';
import { readDayQuote } from './saved-bars.ts';
import { loadReport, refetchReport, type ReportSource } from './saved-reports.ts';

/** How long to wait before asking again for what may be out by now. */
const RETRY = 12 * 60 * 60_000;

/**
 * Whether the period after the newest one reported is over, as nothing is reported on it before.
 * `newest` starts with the last month of its period: `2026-09`.
 */
const isNextOver = (newest: string | undefined, months: number): boolean => {
  if (!newest) {
    return true;
  }
  const [year, month] = newest.split('-').map(Number);
  return Date.now() >= Date.UTC(year, month + months);
};

const describeValuation = (instrument: Instrument): ReportSource<ValuationDay> => ({
  async fetchRows(known) {
    const last = known.at(-1);
    const from = last && addDays(last.date, 1);
    return [...known, ...(await fetchValuationDays(instrument.id, from))];
  },
  isCurrent: async ({ checkedAt, rows }) => {
    const newest = rows.at(-1);
    return isSeriesCurrent(
      { checkedAt, newest: newest ? Date.parse(newest.date) : 0 },
      { instrument, quote: await readDayQuote(instrument.id) },
    );
  },
  kind: 'valuation',
  symbol: instrument.id,
});

const describeRevenue = ({ id }: Instrument): ReportSource<RevenueMonth> => ({
  fetchRows: () => fetchRevenueMonths(id),
  isCurrent: ({ checkedAt, rows }) =>
    !isNextOver(rows.at(-1)?.month, 1) || Date.now() - checkedAt < RETRY,
  kind: 'revenue',
  symbol: id,
});

const describeStatement = (
  { id }: Instrument,
  kind: StatementKind,
): ReportSource<StatementItem> => ({
  fetchRows: () => fetchStatementItems(id, kind),
  isCurrent({ checkedAt, rows }) {
    const newest = rows
      .flatMap(({ values }) => Object.keys(values))
      .reduce((last, quarter) => (quarter > last ? quarter : last), '');
    return !isNextOver(newest, 3) || Date.now() - checkedAt < RETRY;
  },
  kind,
  symbol: id,
});

const describeDividends = ({ id }: Instrument): ReportSource<TaiwanDividendRow> => ({
  fetchRows: () => fetchDividendRows(id),
  isCurrent: ({ checkedAt }) => Date.now() - checkedAt < RETRY,
  kind: 'dividends',
  symbol: id,
});

/** Only a company reports on itself; a fund has dividends alone. */
const isCompany = ({ market, type }: Instrument): boolean => market === 'tw' && type === 'stock';

const NOTHING = { isLimited: false, rows: [] };

/** The ratios of every trading day known of a Taiwan stock, oldest first. */
export const loadValuationDays = async (
  instrument: Instrument,
): Promise<ReportAnswer<ValuationDay>> =>
  isCompany(instrument) ? loadReport(describeValuation(instrument)) : NOTHING;

/** What a Taiwan company sold in every month known, oldest first. */
export const loadRevenueMonths = async (
  instrument: Instrument,
): Promise<ReportAnswer<RevenueMonth>> =>
  isCompany(instrument) ? loadReport(describeRevenue(instrument)) : NOTHING;

export const loadStatementItems = async (
  instrument: Instrument,
  kind: StatementKind,
): Promise<ReportAnswer<StatementItem>> =>
  isCompany(instrument) ? loadReport(describeStatement(instrument, kind)) : NOTHING;

/** The dividends of a Taiwan stock or fund as announced, oldest first. */
export const loadDividendRows = async (
  instrument: Instrument,
): Promise<ReportAnswer<TaiwanDividendRow>> =>
  hasChips(instrument) ? loadReport(describeDividends(instrument)) : NOTHING;

/** Gets one of the reports on a Taiwan stock again, whole. */
export const refetchFundamentals = async (
  instrument: Instrument,
  kind: FundamentalKind,
): Promise<void> => {
  if (kind === 'dividends') {
    return hasChips(instrument) ? refetchReport(describeDividends(instrument)) : undefined;
  }
  if (!isCompany(instrument)) {
    return;
  }
  switch (kind) {
    case 'revenue':
      return refetchReport(describeRevenue(instrument));
    case 'valuation':
      return refetchReport(describeValuation(instrument));
    default:
      return refetchReport(describeStatement(instrument, kind));
  }
};
