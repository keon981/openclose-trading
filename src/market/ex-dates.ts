import type { TaiwanExchange } from './daily-reports.ts';
import { fetchAnswer, parseDate, parseNumber, readRows, type Columns } from './exchange-tables.ts';

interface DateRange {
  from: string;
  to: string;
}

/** A day on which a stock traded without its dividend or rights for the first time. */
export interface ExDay {
  /** What it closed at the day before, as it traded. */
  closeBefore: number | null;
  date: string;
}

interface ExReport {
  columns: Columns<'closeBefore' | 'date' | 'symbol'>;
  getUrl: (range: DateRange) => string;
}

/** What the exchanges list as traded without its dividend or rights for the first time. */
const EX_REPORTS: Record<TaiwanExchange, ExReport> = {
  tpex: {
    columns: {
      closeBefore: [3, '除權息前收盤價'],
      date: [0, '除權息日期'],
      symbol: [1, '代號'],
    },
    getUrl: ({ from, to }) =>
      `https://www.tpex.org.tw/www/zh-tw/bulletin/exDailyQ?startDate=${from.replaceAll('-', '/')}&endDate=${to.replaceAll('-', '/')}&response=json`,
  },
  twse: {
    columns: {
      closeBefore: [2, 'Closing Price before Ex-right/Ex-dividend'],
      date: [0, 'Date'],
      symbol: [1, 'Security Code'],
    },
    getUrl: ({ from, to }) =>
      `https://www.twse.com.tw/rwd/en/exRight/TWT49U?startDate=${from.replaceAll('-', '')}&endDate=${to.replaceAll('-', '')}&response=json`,
  },
};

/** The stocks that went ex-dividend or ex-rights between two dates, both included, by code. */
export const fetchExDays = async (
  exchange: TaiwanExchange,
  range: DateRange,
): Promise<Map<string, ExDay[]>> => {
  const { columns, getUrl } = EX_REPORTS[exchange];
  const days = new Map<string, ExDay[]>();
  const rows = readRows(await fetchAnswer(getUrl(range)), columns);
  for (const { closeBefore, date, symbol } of rows) {
    const day = { closeBefore: parseNumber(closeBefore), date: parseDate(date) };
    days.set(symbol, [...(days.get(symbol) ?? []), day]);
  }
  return days;
};
