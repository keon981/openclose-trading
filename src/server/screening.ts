import { inArray, sql } from 'void/db';
import {
  collection,
  dailyPrice,
  holderDistribution,
  institutionFlow,
  instrument,
  marginBalance,
  monthlyRevenue,
  priceAdjustment,
  screenMetric,
  valuation,
} from '../../db/schema.ts';
import type { ScreenRow, StockMetrics } from '../market/screening.ts';
import { calculateMetrics, type StockHistory } from '../market/stock-metrics.ts';
import { queryRows } from './query.ts';

type HistoryRow = Omit<StockHistory, 'flows' | 'revenue' | 'valuation'> &
  Record<'dealer' | 'foreign' | 'trust', number[]> &
  Pick<
    StockMetrics,
    'dividendYield' | 'pbRatio' | 'peRatio' | 'revenueCumulative' | 'revenueMonth' | 'revenueYear'
  > & { symbol: string };

export interface StockMetricsRow {
  metrics: StockMetrics;
  symbol: string;
}

export interface ScreenTable {
  /** The day the figures are of. */
  date: string | null;
  rows: ScreenRow[];
}

export const SCREENING_REPORT = 'screening';

const STOCKS_AT_ONCE = 300;
/** Holds the 240 trading days the longest average takes. */
const HISTORY_DAYS = 400;
const FLOW_DAYS = 60;
const MARGIN_DAYS = 6;
/** The size of holding over 1,000 lots. */
const LARGEST_LEVEL = 15;

/** The newest days for which both exchanges have reported, the last one first. */
const readReportedDays = async (kind: string, count: number): Promise<string[]> => {
  const days = await queryRows<{ date: string }>(sql`
    select date::text as date
    from ${collection}
    where report in (${`tpex-${kind}`}, ${`twse-${kind}`}) and row_count > 0
    group by date
    having count(*) = 2
    order by date desc
    limit ${count}
  `);
  return days.map(({ date }) => date);
};

const readHistories = (
  symbols: string[],
  { flowDays, marginDays, newest }: { flowDays: string[]; marginDays: string[]; newest: string },
): Promise<HistoryRow[]> =>
  queryRows<HistoryRow>(sql`
    select price.*, flow.*, balance.margins, holding.holdings, revenue.*,
      ratio.dividend_yield as "dividendYield",
      ratio.pb_ratio as "pbRatio",
      ratio.pe_ratio as "peRatio"
    from (
      select bar.symbol,
        json_agg(bar.close * adjustment.factor order by bar.date) as close,
        json_agg(bar.high * adjustment.factor order by bar.date) as high,
        json_agg(bar.low * adjustment.factor order by bar.date) as low,
        json_agg(bar.volume order by bar.date) as volume,
        (array_agg(bar.turnover order by bar.date desc))[1] as turnover
      from ${dailyPrice} as bar
      cross join lateral (
        select coalesce(exp(sum(ln(factor))), 1) as factor
        from ${priceAdjustment}
        where symbol = bar.symbol and date > bar.date and date <= ${newest}
      ) as adjustment
      where ${inArray(sql`bar.symbol`, symbols)}
        and bar.date between ${newest}::date - ${HISTORY_DAYS}::int and ${newest}
      group by bar.symbol
      having max(bar.date) = ${newest}
    ) as price
    cross join lateral (
      select
        coalesce(json_agg(coalesce(dealer, 0) order by day), '[]') as dealer,
        coalesce(json_agg(coalesce("foreign", 0) order by day), '[]') as "foreign",
        coalesce(json_agg(coalesce(trust, 0) order by day), '[]') as trust
      from json_array_elements_text(${JSON.stringify(flowDays)}::json) as day
      left join ${institutionFlow} as net on net.symbol = price.symbol and net.date = day::date
    ) as flow
    cross join lateral (
      select coalesce(
        json_agg(json_build_object('margin', margin, 'short', short) order by date), '[]'
      ) as margins
      from ${marginBalance}
      where symbol = price.symbol
        and date in (select json_array_elements_text(${JSON.stringify(marginDays)}::json)::date)
    ) as balance
    cross join lateral (
      select coalesce(json_agg(percents[${sql.raw(String(LARGEST_LEVEL))}] order by date), '[]')
        as holdings
      from ${holderDistribution}
      where symbol = price.symbol
    ) as holding
    left join lateral (
      select round(change_cumulative::numeric, 2)::float8 as "revenueCumulative",
        round(change_month::numeric, 2)::float8 as "revenueMonth",
        round(change_year::numeric, 2)::float8 as "revenueYear"
      from ${monthlyRevenue}
      where symbol = price.symbol
      order by month desc
      limit 1
    ) as revenue on true
    left join ${valuation} as ratio on ratio.symbol = price.symbol
  `);

/** Works out the metrics of every Taiwan stock that traded on the newest day. */
export const calculateAllMetrics = async (): Promise<{ date: string; rows: StockMetricsRow[] }> => {
  const [[newest], flowDays, marginDays] = await Promise.all([
    readReportedDays('price', 1),
    readReportedDays('institution', FLOW_DAYS),
    readReportedDays('margin', MARGIN_DAYS),
  ]);
  const traded = await queryRows<{ symbol: string }>(
    sql`select symbol from ${dailyPrice} where date = ${newest} order by symbol`,
  );
  const rows: StockMetricsRow[] = [];
  for (let start = 0; start < traded.length; start += STOCKS_AT_ONCE) {
    const symbols = traded.slice(start, start + STOCKS_AT_ONCE).map(({ symbol }) => symbol);
    const histories = await readHistories(symbols, { flowDays, marginDays, newest });
    for (const { symbol, ...history } of histories) {
      const { dealer, foreign, trust } = history;
      const { dividendYield, pbRatio, peRatio } = history;
      const { revenueCumulative, revenueMonth, revenueYear } = history;
      rows.push({
        metrics: calculateMetrics({
          ...history,
          flows: { dealer, foreign, trust },
          revenue: { revenueCumulative, revenueMonth, revenueYear },
          valuation: { dividendYield, pbRatio, peRatio },
        }),
        symbol,
      });
    }
  }
  return { date: newest, rows };
};

/** Every stock with its metrics, as of the last time they were worked out. */
export const loadScreenTable = async (): Promise<ScreenTable> => {
  const [rows, [last]] = await Promise.all([
    queryRows<ScreenRow>(sql`
      select metric.symbol, metric.metrics, item.name,
        case when item.type = 'etf' then 'ETF' else coalesce(company.industry, '其他') end
          as industry
      from ${screenMetric} as metric
      join ${instrument} as item on item.id = metric.symbol
      left join lateral (
        select industry
        from ${monthlyRevenue}
        where symbol = metric.symbol
        order by month desc
        limit 1
      ) as company on true
      order by metric.symbol
    `),
    queryRows<{ date: string }>(
      sql`select max(date)::text as date from ${collection} where report = ${SCREENING_REPORT}`,
    ),
  ]);
  return { date: last.date, rows };
};
