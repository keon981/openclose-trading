import type { TaiwanExchange } from './daily-reports.ts';
import { fetchAnswer, parseDate, readRows, type Columns } from './exchange-tables.ts';

interface DateRange {
  from: string;
  to: string;
}

interface ExReport {
  columns: Columns<'date' | 'symbol'>;
  getUrl: (range: DateRange) => string;
}

/** What the exchanges list as traded without its dividend or rights for the first time. */
const EX_REPORTS: Record<TaiwanExchange, ExReport> = {
  tpex: {
    columns: { date: [0, '除權息日期'], symbol: [1, '代號'] },
    getUrl: ({ from, to }) =>
      `https://www.tpex.org.tw/www/zh-tw/bulletin/exDailyQ?startDate=${from.replaceAll('-', '/')}&endDate=${to.replaceAll('-', '/')}&response=json`,
  },
  twse: {
    columns: { date: [0, '資料日期'], symbol: [1, '股票代號'] },
    getUrl: ({ from, to }) =>
      `https://www.twse.com.tw/rwd/zh/exRight/TWT49U?startDate=${from.replaceAll('-', '')}&endDate=${to.replaceAll('-', '')}&response=json`,
  },
};

/** The stocks that went ex-dividend or ex-rights between two dates, both included, by code. */
export const fetchExDates = async (
  exchange: TaiwanExchange,
  range: DateRange,
): Promise<Map<string, string[]>> => {
  const { columns, getUrl } = EX_REPORTS[exchange];
  const dates = new Map<string, string[]>();
  for (const { date, symbol } of readRows(await fetchAnswer(getUrl(range)), columns)) {
    dates.set(symbol, [...(dates.get(symbol) ?? []), parseDate(date)]);
  }
  return dates;
};
