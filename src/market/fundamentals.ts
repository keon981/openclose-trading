import { z } from 'zod';
import type { TaiwanExchange } from './daily-reports.ts';
import { fetchAnswer, parseNumber, readRows, type Columns } from './exchange-tables.ts';

/** Ratios of a stock at a day's close; null where it has no earnings, or paid no dividend. */
export interface Valuation {
  /** Percent. */
  dividendYield: number | null;
  pbRatio: number | null;
  peRatio: number | null;
  symbol: string;
}

/** Revenue in thousands of dollars, with its changes in percent. */
export interface MonthlyRevenue {
  /** Of the year so far, against the year before. */
  changeCumulative: number | null;
  changeMonth: number | null;
  changeYear: number | null;
  industry: string;
  /** The first day of the month. */
  month: string;
  revenue: number;
  symbol: string;
}

/** Who holds a security at the end of a week, by the size of the holding, smallest first. */
export interface HolderDistribution {
  date: string;
  holders: number[];
  /** Percent of the shares in custody. */
  percents: number[];
  symbol: string;
}

type ValuationColumn = 'dividendYield' | 'pbRatio' | 'peRatio' | 'symbol';

const VALUATION_REPORTS: Record<
  TaiwanExchange,
  { columns: Columns<ValuationColumn>; getUrl: (date: string) => string }
> = {
  tpex: {
    columns: {
      dividendYield: [5, '殖利率(%)'],
      pbRatio: [6, '股價淨值比'],
      peRatio: [2, '本益比'],
      symbol: [0, '股票代號'],
    },
    getUrl: (date) =>
      `https://www.tpex.org.tw/www/zh-tw/afterTrading/peQryDate?date=${date.replaceAll('-', '/')}&cate=&response=json`,
  },
  twse: {
    columns: {
      dividendYield: [3, '殖利率(%)'],
      pbRatio: [6, '股價淨值比'],
      peRatio: [5, '本益比'],
      symbol: [0, '證券代號'],
    },
    getUrl: (date) =>
      `https://www.twse.com.tw/rwd/zh/afterTrading/BWIBBU_d?date=${date.replaceAll('-', '')}&selectType=ALL&response=json`,
  },
};

const REVENUE_LISTS: Record<TaiwanExchange, string> = {
  tpex: 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O',
  twse: 'https://openapi.twse.com.tw/v1/opendata/t187ap05_L',
};

const HOLDER_LIST = 'https://opendata.tdcc.com.tw/getOD.ashx?id=1-5';
const HOLDER_COLUMNS = '資料日期,證券代號,持股分級,人數,股數,占集保庫存數比例%';
/** The sizes run from 1–999 shares to over 1,000,000; the list adds a correction and a total. */
const HOLDER_LEVELS = 15;
const REQUEST_TIMEOUT = 60_000;

const revenueSchema = z.object({
  公司代號: z.string(),
  產業別: z.string(),
  '營業收入-上月比較增減(%)': z.string(),
  '營業收入-去年同月增減(%)': z.string(),
  '營業收入-當月營收': z.string(),
  '累計營業收入-前期比較增減(%)': z.string(),
  資料年月: z.string().regex(/^\d{5}$/),
});

export const readValuations = (
  exchange: TaiwanExchange,
  answer: unknown,
  date: string,
): Valuation[] =>
  readRows(answer, VALUATION_REPORTS[exchange].columns, date).map(
    ({ dividendYield, pbRatio, peRatio, symbol }) => ({
      dividendYield: parseNumber(dividendYield),
      pbRatio: parseNumber(pbRatio),
      peRatio: parseNumber(peRatio),
      symbol,
    }),
  );

export const readRevenues = (answer: unknown): MonthlyRevenue[] =>
  z
    .array(revenueSchema)
    .parse(answer)
    .map((row) => ({
      changeCumulative: parseNumber(row['累計營業收入-前期比較增減(%)']),
      changeMonth: parseNumber(row['營業收入-上月比較增減(%)']),
      changeYear: parseNumber(row['營業收入-去年同月增減(%)']),
      industry: row.產業別,
      month: `${Number(row.資料年月.slice(0, 3)) + 1911}-${row.資料年月.slice(3)}-01`,
      revenue: parseNumber(row['營業收入-當月營收']) ?? 0,
      symbol: row.公司代號,
    }));

export const readHolderDistributions = (csv: string): HolderDistribution[] => {
  const [header, ...lines] = csv.replace('\u{feff}', '').trim().split(/\r?\n/);
  if (header !== HOLDER_COLUMNS) {
    throw new Error(`The list of holders has other columns: ${header}`);
  }
  const bySymbol = new Map<string, HolderDistribution>();
  for (const line of lines) {
    const [day, code, level, holders, , percent] = line.split(',');
    const index = Number(level) - 1;
    if (index >= HOLDER_LEVELS) {
      continue;
    }
    const symbol = code.trim();
    const known = bySymbol.get(symbol) ?? {
      date: `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}`,
      holders: [],
      percents: [],
      symbol,
    };
    known.holders[index] = Number(holders);
    known.percents[index] = Number(percent);
    bySymbol.set(symbol, known);
  }
  return [...bySymbol.values()];
};

export const fetchValuations = async (
  exchange: TaiwanExchange,
  date: string,
): Promise<Valuation[]> =>
  readValuations(exchange, await fetchAnswer(VALUATION_REPORTS[exchange].getUrl(date)), date);

/** The newest month's revenue of the companies that have reported it so far. */
export const fetchRevenues = async (exchange: TaiwanExchange): Promise<MonthlyRevenue[]> =>
  readRevenues(await fetchAnswer(REVENUE_LISTS[exchange]));

/** The newest week's distribution of every security: no older ones are published. */
export const fetchHolderDistributions = async (): Promise<HolderDistribution[]> => {
  const response = await fetch(HOLDER_LIST, { signal: AbortSignal.timeout(REQUEST_TIMEOUT) });
  if (!response.ok) {
    throw new Error(`The custodian answered ${response.status}`);
  }
  return readHolderDistributions(await response.text());
};
