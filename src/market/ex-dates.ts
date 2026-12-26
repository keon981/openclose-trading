import type { TaiwanExchange } from './daily-reports.ts';
import { fetchAnswer, parseDate, parseNumber, readRows, type Columns } from './exchange-tables.ts';

interface DateRange {
  from: string;
  to: string;
}

type ExKind = 'capital_reduction' | 'dividend' | 'par_change' | 'split';

/**
 * A day from which a stock trades at another price level: without its dividend or rights, or again
 * after a halt for a capital reduction, another par value or a split.
 */
export interface ExDay {
  /** What it closed at on its last day of trading before, as it traded. */
  closeBefore: number | null;
  date: string;
  kind: ExKind;
}

interface ExReport {
  columns: Columns<'closeBefore' | 'date' | 'symbol'>;
  kind: ExKind;
  /** Where it is on the website of the exchange. */
  path: string;
}

interface ExSource {
  getUrl: (path: string, range: DateRange) => string;
  reports: ExReport[];
}

/** Between two reports, as the exchanges block an address that asks too often. */
const PACE = 300;

/** What each exchange lists of such days, one report for each kind. */
const EX_SOURCES: Record<TaiwanExchange, ExSource> = {
  tpex: {
    getUrl: (path, { from, to }) =>
      `https://www.tpex.org.tw/www/zh-tw/bulletin/${path}?startDate=${from.replaceAll('-', '/')}&endDate=${to.replaceAll('-', '/')}&response=json`,
    reports: [
      {
        columns: {
          closeBefore: [3, '除權息前收盤價'],
          date: [0, '除權息日期'],
          symbol: [1, '代號'],
        },
        kind: 'dividend',
        path: 'exDailyQ',
      },
      {
        columns: {
          closeBefore: [3, '最後交易日之收盤價格'],
          date: [0, '恢復買賣日期'],
          symbol: [1, '股票代號'],
        },
        kind: 'capital_reduction',
        path: 'revivt',
      },
      {
        columns: {
          closeBefore: [3, '最後交易日之收盤價格'],
          date: [0, '恢復買賣日期'],
          symbol: [1, '證券代號'],
        },
        kind: 'par_change',
        path: 'pvChgRslt',
      },
      {
        columns: {
          closeBefore: [3, '最後交易日之收盤價格'],
          date: [0, '恢復買賣日期'],
          symbol: [1, '證券代號'],
        },
        kind: 'split',
        path: 'etfSplitRslt',
      },
    ],
  },
  twse: {
    getUrl: (path, { from, to }) =>
      `https://www.twse.com.tw/rwd/${path}?startDate=${from.replaceAll('-', '')}&endDate=${to.replaceAll('-', '')}&response=json`,
    reports: [
      {
        columns: {
          closeBefore: [2, 'Closing Price before Ex-right/Ex-dividend'],
          date: [0, 'Date'],
          symbol: [1, 'Security Code'],
        },
        kind: 'dividend',
        path: 'en/exRight/TWT49U',
      },
      {
        columns: {
          closeBefore: [3, '停止買賣前收盤價格'],
          date: [0, '恢復買賣日期'],
          symbol: [1, '股票代號'],
        },
        kind: 'capital_reduction',
        path: 'zh/reducation/TWTAUU',
      },
      {
        columns: {
          closeBefore: [3, '停止買賣前收盤價格'],
          date: [0, '恢復買賣日期'],
          symbol: [1, '股票代號'],
        },
        kind: 'par_change',
        path: 'zh/change/TWTB8U',
      },
      {
        columns: {
          closeBefore: [4, '停止買賣前收盤價格'],
          date: [0, '恢復買賣日期'],
          symbol: [1, 'ETF代號'],
        },
        kind: 'split',
        path: 'zh/split/TWTCAU',
      },
    ],
  },
};

const pause = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, PACE);
  });

/**
 * The stocks whose price level changed between two dates, both included, by code. The reports are
 * asked for one after another, and one that fails fails them all: a day that is missing without a
 * word would have prices from before and after it put together.
 */
export const fetchExDays = async (
  exchange: TaiwanExchange,
  range: DateRange,
  wait = pause,
): Promise<Map<string, ExDay[]>> => {
  const { getUrl, reports } = EX_SOURCES[exchange];
  const days = new Map<string, ExDay[]>();
  for (const [index, { columns, kind, path }] of reports.entries()) {
    if (index > 0) {
      await wait();
    }
    const rows = readRows(await fetchAnswer(getUrl(path, range)), columns);
    for (const { closeBefore, date, symbol } of rows) {
      const day = { closeBefore: parseNumber(closeBefore), date: parseDate(date), kind };
      days.set(symbol, [...(days.get(symbol) ?? []), day]);
    }
  }
  return days;
};
