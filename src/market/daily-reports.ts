import { fetchAnswer, parseNumber, readRows, type Columns } from './exchange-tables.ts';

export type TaiwanExchange = 'tpex' | 'twse';

export interface DailyPrice {
  close: number;
  high: number;
  low: number;
  open: number;
  symbol: string;
  turnover: number;
  volume: number;
}

/** Net shares bought. The foreign figure leaves out foreign dealers, which count as dealers. */
export interface InstitutionFlow {
  dealer: number;
  foreign: number;
  symbol: string;
  trust: number;
}

/** In lots of 1,000 shares. */
export interface MarginBalance {
  margin: number;
  marginLimit: number;
  offset: number;
  short: number;
  symbol: string;
}

interface Report<Name extends string> {
  columns: Columns<Name>;
  getUrl: (date: string) => string;
}

type PriceColumn = 'close' | 'high' | 'low' | 'open' | 'symbol' | 'turnover' | 'volume';
type FlowColumn = 'dealer' | 'foreign' | 'symbol' | 'trust';
type MarginColumn = 'margin' | 'marginLimit' | 'offset' | 'short' | 'symbol';

const TWSE = 'https://www.twse.com.tw/rwd/zh';
const TPEX = 'https://www.tpex.org.tw/www/zh-tw';

const toTwseDate = (date: string): string => date.replaceAll('-', '');
const toTpexDate = (date: string): string => date.replaceAll('-', '/');

const PRICE_REPORTS: Record<TaiwanExchange, Report<PriceColumn>> = {
  tpex: {
    columns: {
      close: [2, '收盤'],
      high: [5, '最高'],
      low: [6, '最低'],
      open: [4, '開盤'],
      symbol: [0, '代號'],
      turnover: [8, '成交金額(元)'],
      volume: [7, '成交股數'],
    },
    getUrl: (date) => `${TPEX}/afterTrading/otc?date=${toTpexDate(date)}&type=EW&response=json`,
  },
  twse: {
    columns: {
      close: [8, '收盤價'],
      high: [6, '最高價'],
      low: [7, '最低價'],
      open: [5, '開盤價'],
      symbol: [0, '證券代號'],
      turnover: [4, '成交金額'],
      volume: [2, '成交股數'],
    },
    getUrl: (date) =>
      `${TWSE}/afterTrading/MI_INDEX?date=${toTwseDate(date)}&type=ALLBUT0999&response=json`,
  },
};

const FLOW_REPORTS: Record<TaiwanExchange, Report<FlowColumn>> = {
  tpex: {
    columns: {
      dealer: [22, '買賣超股數'],
      foreign: [4, '買賣超股數'],
      symbol: [0, '代號'],
      trust: [13, '買賣超股數'],
    },
    getUrl: (date) =>
      `${TPEX}/insti/dailyTrade?type=Daily&sect=EW&date=${toTpexDate(date)}&response=json`,
  },
  twse: {
    columns: {
      dealer: [11, '自營商買賣超股數'],
      foreign: [4, '外陸資買賣超股數(不含外資自營商)'],
      symbol: [0, '證券代號'],
      trust: [10, '投信買賣超股數'],
    },
    getUrl: (date) =>
      `${TWSE}/fund/T86?date=${toTwseDate(date)}&selectType=ALLBUT0999&response=json`,
  },
};

const MARGIN_REPORTS: Record<TaiwanExchange, Report<MarginColumn>> = {
  tpex: {
    columns: {
      margin: [6, '資餘額'],
      marginLimit: [9, '資限額'],
      offset: [18, '資券相抵(張)'],
      short: [14, '券餘額'],
      symbol: [0, '代號'],
    },
    getUrl: (date) => `${TPEX}/margin/balance?date=${toTpexDate(date)}&response=json`,
  },
  twse: {
    columns: {
      margin: [6, '今日餘額'],
      marginLimit: [7, '次一營業日限額'],
      offset: [14, '資券互抵'],
      short: [12, '今日餘額'],
      symbol: [0, '代號'],
    },
    getUrl: (date) =>
      `${TWSE}/marginTrading/MI_MARGN?date=${toTwseDate(date)}&selectType=ALL&response=json`,
  },
};

/** The rows with every number present: a stock that did not trade has no prices. */
const readNumbers = <Name extends string>(
  answer: unknown,
  { columns }: Report<Name | 'symbol'>,
  date: string,
): (Record<Name, number> & { symbol: string })[] =>
  readRows(answer, columns, date).flatMap(({ symbol, ...cells }) => {
    const numbers = Object.entries<string>(cells).map(
      ([name, text]) => [name, parseNumber(text)] as const,
    );
    return numbers.some(([, value]) => value === null)
      ? []
      : ({ symbol, ...Object.fromEntries(numbers) } as Record<Name, number> & { symbol: string });
  });

export const readPrices = (exchange: TaiwanExchange, answer: unknown, date: string): DailyPrice[] =>
  readNumbers(answer, PRICE_REPORTS[exchange], date);

export const readFlows = (
  exchange: TaiwanExchange,
  answer: unknown,
  date: string,
): InstitutionFlow[] => readNumbers(answer, FLOW_REPORTS[exchange], date);

export const readMargins = (
  exchange: TaiwanExchange,
  answer: unknown,
  date: string,
): MarginBalance[] => readNumbers(answer, MARGIN_REPORTS[exchange], date);

export const fetchPrices = async (exchange: TaiwanExchange, date: string): Promise<DailyPrice[]> =>
  readPrices(exchange, await fetchAnswer(PRICE_REPORTS[exchange].getUrl(date)), date);

export const fetchFlows = async (
  exchange: TaiwanExchange,
  date: string,
): Promise<InstitutionFlow[]> =>
  readFlows(exchange, await fetchAnswer(FLOW_REPORTS[exchange].getUrl(date)), date);

export const fetchMargins = async (
  exchange: TaiwanExchange,
  date: string,
): Promise<MarginBalance[]> =>
  readMargins(exchange, await fetchAnswer(MARGIN_REPORTS[exchange].getUrl(date)), date);
