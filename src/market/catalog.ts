import type { Instrument, InstrumentType } from './types.ts';
import { fetchUsInstruments, type YahooClient } from './yahoo.ts';

interface TwseRow {
  Code: string;
  Name: string;
}

interface TpexRow {
  CompanyName: string;
  SecuritiesCompanyCode: string;
}

const TWSE_LIST = 'https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL';
const TPEX_LIST = 'https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes';

const TAIWAN = {
  currency: 'TWD',
  delayMinutes: 20,
  market: 'tw',
  minTick: 0.01,
  timeZone: 'Asia/Taipei',
} as const;

/** No exchange list holds the indices themselves. */
export const TAIEX: Instrument = {
  ...TAIWAN,
  exchange: 'TWSE',
  id: '^TWII',
  name: '加權指數',
  sourceSymbol: '^TWII',
  type: 'index',
};

/** Yahoo has neither prices nor bars of this one: they take the key of a broker. */
export const TPEX_INDEX: Instrument = {
  ...TAIWAN,
  exchange: 'TPEx',
  id: '^TWOII',
  name: '櫃買指數',
  sourceSymbol: '^TWOII',
  type: 'index',
};

/** Yahoo cannot search by Chinese name, so the best-known US indices and futures get theirs here. */
const US_BENCHMARK_NAMES: Record<string, string> = {
  'BTC=F': '比特幣期貨',
  'CL=F': '輕原油期貨',
  'ES=F': '標普 500 期貨',
  'GC=F': '黃金期貨',
  'HG=F': '銅期貨',
  'NG=F': '天然氣期貨',
  'NQ=F': '那斯達克 100 期貨',
  'RTY=F': '羅素 2000 期貨',
  'SI=F': '白銀期貨',
  'YM=F': '道瓊期貨',
  '^DJI': '道瓊工業指數',
  '^GSPC': '標普 500 指數',
  '^IXIC': '那斯達克綜合指數',
  '^NDX': '那斯達克 100 指數',
  '^RUT': '羅素 2000 指數',
  '^SOX': '費城半導體指數',
  '^TNX': '美國 10 年期公債殖利率',
  '^VIX': 'VIX 波動率指數',
};

/** The patterns of the exchanges' codes, of which the first that fits counts. */
const TAIWAN_CODES: [RegExp, InstrumentType][] = [
  // C trades in a foreign currency, and D is managed actively.
  [/^00\d{3}[BCD]$/, 'bond_etf'],
  // B follows bonds, L is leveraged and R inverse.
  [/^02\d{3}[\dBLR]$/, 'etn'],
  [/^01\d{3}T$/, 'reit'],
  [/^0/, 'etf'],
  [/^91\d{2,4}$/, 'tdr'],
  [/^[1-9]\d{3}[A-Z]\d?$/, 'preferred'],
];

/** What a security of the Taiwan exchanges is, which their lists tell by its code alone. */
export const classifyTaiwanInstrument = (id: string): InstrumentType =>
  TAIWAN_CODES.find(([pattern]) => pattern.test(id))?.[1] ?? 'stock';

const toTaiwanInstrument = (id: string, name: string, exchange: 'TPEx' | 'TWSE'): Instrument => ({
  ...TAIWAN,
  exchange,
  id,
  name: name.trim(),
  sourceSymbol: `${id}.${exchange === 'TWSE' ? 'TW' : 'TWO'}`,
  type: classifyTaiwanInstrument(id),
});

const fetchList = async <T>(url: string): Promise<T[]> => {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) {
    throw new Error(`${new URL(url).hostname} answered ${response.status}`);
  }
  return response.json();
};

export const fetchTaiwanInstruments = async (): Promise<Instrument[]> => {
  const [twse, tpex] = await Promise.all([
    fetchList<TwseRow>(TWSE_LIST),
    fetchList<TpexRow>(TPEX_LIST),
  ]);
  return [
    TAIEX,
    TPEX_INDEX,
    ...twse.map(({ Code, Name }) => toTaiwanInstrument(Code, Name, 'TWSE')),
    ...tpex.map(({ CompanyName, SecuritiesCompanyCode }) =>
      toTaiwanInstrument(SecuritiesCompanyCode, CompanyName, 'TPEx'),
    ),
  ];
};

export const fetchUsBenchmarks = async (client: YahooClient): Promise<Instrument[]> => {
  const instruments = await fetchUsInstruments(client, Object.keys(US_BENCHMARK_NAMES));
  return instruments.map((item) => ({ ...item, name: US_BENCHMARK_NAMES[item.id] }));
};
