import { z } from 'zod';
import { fetchFinMind } from './finmind.ts';

export interface ValuationDay {
  /** As `2026-12-24`. */
  date: string;
  /** In percent. */
  dividendYield: number;
  pbRatio: number;
  /** Null for a company that made no profit. */
  peRatio: number | null;
}

export interface RevenueMonth {
  /** The month it was earned in, as `2026-11`. */
  month: string;
  /** In dollars. */
  revenue: number;
}

export type StatementKind = 'balance' | 'cash-flow' | 'income';

/** A line of a statement, over the quarters. */
export interface StatementItem {
  id: string;
  name: string;
  /** In dollars, by the last day of the quarter: `2026-09-30`. */
  values: Record<string, number>;
}

const EARLIEST = '1990-01-01';

const VALUATION_ROW = z.object({
  PBR: z.number(),
  PER: z.number(),
  date: z.string(),
  dividend_yield: z.number(),
});

const REVENUE_ROW = z.object({
  revenue: z.number(),
  revenue_month: z.number(),
  revenue_year: z.number(),
});

const STATEMENT_ROW = z.object({
  date: z.string(),
  origin_name: z.string(),
  type: z.string(),
  value: z.number(),
});

export type StatementRow = z.output<typeof STATEMENT_ROW>;

const STATEMENT_DATASETS: Record<StatementKind, string> = {
  balance: 'TaiwanStockBalanceSheet',
  'cash-flow': 'TaiwanStockCashFlowsStatement',
  income: 'TaiwanStockFinancialStatements',
};

/** What share of the total each line is comes as a line of its own. */
const SHARE_SUFFIX = '_per';

/** Lines that come twice, under two names. */
const SAME_AS: Record<string, string> = {
  IncomeBeforeIncomeTaxFromContinuingOperations: 'NetIncomeBeforeTax',
  NetCashInflowFromOperatingActivities: 'CashFlowsFromOperatingActivities',
};

/** The lines of the newest quarter come first, by the names and in the order it has them. */
export const readStatementItems = (rows: StatementRow[]): StatementItem[] => {
  const items = new Map<string, StatementItem>();
  for (const { date, origin_name: name, type, value } of rows.toSorted((a, b) =>
    b.date.localeCompare(a.date),
  )) {
    if (!type.endsWith(SHARE_SUFFIX)) {
      const id = SAME_AS[type] ?? type;
      const item = items.get(id) ?? { id, name, values: {} };
      item.values[date] ??= value;
      items.set(id, item);
    }
  }
  return [...items.values()];
};

/** Oldest first, from a date on. */
export const fetchValuationDays = async (
  code: string,
  from = EARLIEST,
): Promise<ValuationDay[]> => {
  const rows = await fetchFinMind({
    dataId: code,
    dataset: 'TaiwanStockPER',
    from,
    row: VALUATION_ROW,
  });
  return rows.map(({ PBR, PER, date, dividend_yield }) => ({
    date,
    dividendYield: dividend_yield,
    pbRatio: PBR,
    peRatio: PER || null,
  }));
};

/** Oldest first. */
export const fetchRevenueMonths = async (code: string): Promise<RevenueMonth[]> => {
  const rows = await fetchFinMind({
    dataId: code,
    dataset: 'TaiwanStockMonthRevenue',
    from: EARLIEST,
    row: REVENUE_ROW,
  });
  return rows.map(({ revenue, revenue_month, revenue_year }) => ({
    month: `${revenue_year}-${String(revenue_month).padStart(2, '0')}`,
    revenue,
  }));
};

export const fetchStatementItems = async (
  code: string,
  kind: StatementKind,
): Promise<StatementItem[]> =>
  readStatementItems(
    await fetchFinMind({
      dataId: code,
      dataset: STATEMENT_DATASETS[kind],
      from: EARLIEST,
      row: STATEMENT_ROW,
    }),
  );
