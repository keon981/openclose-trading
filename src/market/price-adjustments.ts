import type { TaiwanExchange } from './daily-reports.ts';
import {
  fetchAnswer,
  parseNumber,
  parseRocDate,
  readRows,
  type Columns,
} from './exchange-tables.ts';

export interface PriceAdjustment {
  date: string;
  /** What an older price is multiplied by. */
  factor: number;
  reason: string;
  symbol: string;
}

type AdjustmentColumn = 'after' | 'before' | 'date' | 'symbol';

interface AdjustmentReport {
  columns: Columns<AdjustmentColumn>;
  path: string;
  /** Kept with the row, so two events on one day stay apart. */
  reason: string;
}

const REPORTS: Record<TaiwanExchange, AdjustmentReport[]> = {
  tpex: [
    {
      columns: {
        after: [4, '除權息參考價'],
        before: [3, '除權息前收盤價'],
        date: [0, '除權息日期'],
        symbol: [1, '代號'],
      },
      path: 'bulletin/exDailyQ',
      reason: '除權息',
    },
    {
      columns: {
        after: [4, '減資恢復買賣開始日參考價格'],
        before: [3, '最後交易日之收盤價格'],
        date: [0, '恢復買賣日期'],
        symbol: [1, '股票代號'],
      },
      path: 'bulletin/revivt',
      reason: '減資',
    },
    {
      columns: {
        after: [4, '恢復買賣開始參考價'],
        before: [3, '最後交易日之收盤價格'],
        date: [0, '恢復買賣日期'],
        symbol: [1, '證券代號'],
      },
      path: 'bulletin/pvChgRslt',
      reason: '變更面額',
    },
    {
      columns: {
        after: [4, '恢復買賣開始參考價'],
        before: [3, '最後交易日之收盤價格'],
        date: [0, '恢復買賣日期'],
        symbol: [1, '證券代號'],
      },
      path: 'bulletin/etfSplitRslt',
      reason: 'ETF 分割',
    },
  ],
  twse: [
    {
      columns: {
        after: [4, '除權息參考價'],
        before: [3, '除權息前收盤價'],
        date: [0, '資料日期'],
        symbol: [1, '股票代號'],
      },
      path: 'exRight/TWT49U',
      reason: '除權息',
    },
    {
      columns: {
        after: [4, '恢復買賣參考價'],
        before: [3, '停止買賣前收盤價格'],
        date: [0, '恢復買賣日期'],
        symbol: [1, '股票代號'],
      },
      path: 'reducation/TWTAUU',
      reason: '減資',
    },
    {
      columns: {
        after: [4, '恢復買賣參考價'],
        before: [3, '停止買賣前收盤價格'],
        date: [0, '恢復買賣日期'],
        symbol: [1, '股票代號'],
      },
      path: 'change/TWTB8U',
      reason: '變更面額',
    },
    {
      columns: {
        after: [5, '恢復買賣參考價'],
        before: [4, '停止買賣前收盤價格'],
        date: [0, '恢復買賣日期'],
        symbol: [1, 'ETF代號'],
      },
      path: 'split/TWTCAU',
      reason: 'ETF 分割',
    },
  ],
};

const getUrl = (exchange: TaiwanExchange, path: string, from: string, to: string): string =>
  exchange === 'twse'
    ? `https://www.twse.com.tw/rwd/zh/${path}?startDate=${from.replaceAll('-', '')}&endDate=${to.replaceAll('-', '')}&response=json`
    : `https://www.tpex.org.tw/www/zh-tw/${path}?startDate=${from.replaceAll('-', '/')}&endDate=${to.replaceAll('-', '/')}&response=json`;

export const readAdjustments = (exchange: TaiwanExchange, answers: unknown[]): PriceAdjustment[] =>
  REPORTS[exchange].flatMap(({ columns, reason }, index) =>
    readRows(answers[index], columns).flatMap(({ after, before, date, symbol }) => {
      const reference = parseNumber(after);
      const close = parseNumber(before);
      return reference && close
        ? { date: parseRocDate(date), factor: reference / close, reason, symbol }
        : [];
    }),
  );

/** Every change of the reference price between two dates: dividends, rights, reductions and splits. */
export const fetchAdjustments = async (
  exchange: TaiwanExchange,
  from: string,
  to: string,
  pause: () => Promise<void>,
): Promise<PriceAdjustment[]> => {
  const answers: unknown[] = [];
  for (const { path } of REPORTS[exchange]) {
    if (answers.length > 0) {
      await pause();
    }
    answers.push(await fetchAnswer(getUrl(exchange, path, from, to)));
  }
  return readAdjustments(exchange, answers);
};
