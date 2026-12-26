import type { Bar, BarsQuery, Instrument, QuoteSnapshot, Timeframe } from './types.ts';

/** Binance's public market data host: no key, no account. */
const API = 'https://data-api.binance.vision/api/v3';

/** The most bars one request returns. */
const MAX_BARS = 1000;

/** Nothing was traded there before. */
const OPENING = Date.UTC(2017, 6, 1);

const MINUTE = 60_000;

/** A month is taken for its longest. */
const INTERVAL_MINUTES: Record<Timeframe, number> = {
  '1M': 31 * 24 * 60,
  '1d': 24 * 60,
  '1h': 60,
  '1m': 1,
  '1w': 7 * 24 * 60,
  '15m': 15,
  '30m': 30,
  '5m': 5,
};

/** Open time, open, high, low, close, volume, then fields this app has no use for. */
type Kline = [number, string, string, string, string, string, ...unknown[]];

interface Ticker {
  closeTime: number;
  highPrice: string;
  lastPrice: string;
  lowPrice: string;
  openPrice: string;
  prevClosePrice: string;
  priceChange: string;
  priceChangePercent: string;
  symbol: string;
  volume: string;
}

interface ExchangeInfo {
  symbols: {
    baseAsset: string;
    filters: { filterType: string; tickSize?: string }[];
    quoteAsset: string;
    symbol: string;
  }[];
}

const request = async <T>(path: string, params: Record<string, string>): Promise<T> => {
  const response = await fetch(`${API}/${path}?${new URLSearchParams(params)}`, {
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    throw new Error(`Binance answered ${response.status} for ${path}`);
  }
  return response.json();
};

export const toBar = ([time, open, high, low, close, volume]: Kline): Bar => ({
  close: Number(close),
  high: Number(high),
  low: Number(low),
  open: Number(open),
  time,
  volume: Number(volume),
});

/** Up to `countBack` bars older than `before`, oldest first. */
export const fetchBinanceBars = async ({
  before,
  countBack,
  instrument,
  timeframe,
}: BarsQuery): Promise<Bar[]> => {
  const fetchPage = (params: Record<string, string>): Promise<Kline[]> =>
    request('klines', { interval: timeframe, symbol: instrument.sourceSymbol, ...params });

  if (countBack <= MAX_BARS) {
    const klines = await fetchPage({
      limit: String(countBack),
      ...(before === undefined ? {} : { endTime: String(before - 1) }),
    });
    return klines.map(toBar);
  }
  // It trades around the clock, so where a page starts is known without the one after it.
  const span = MAX_BARS * INTERVAL_MINUTES[timeframe] * MINUTE;
  const pages: Promise<Kline[]>[] = [];
  for (
    let end = before ?? Date.now();
    end > OPENING && pages.length * MAX_BARS < countBack;
    end -= span
  ) {
    pages.unshift(
      fetchPage({
        endTime: String(end - 1),
        limit: String(MAX_BARS),
        startTime: String(Math.max(OPENING, end - span)),
      }),
    );
  }
  return (await Promise.all(pages)).flat().map(toBar).slice(-countBack);
};

export const toQuoteSnapshot = (ticker: Ticker): QuoteSnapshot => ({
  change: Number(ticker.priceChange),
  changePercent: Number(ticker.priceChangePercent),
  high: Number(ticker.highPrice),
  id: ticker.symbol,
  isMarketClosed: false,
  last: Number(ticker.lastPrice),
  low: Number(ticker.lowPrice),
  open: Number(ticker.openPrice),
  prevClose: Number(ticker.prevClosePrice),
  time: ticker.closeTime,
  volume: Number(ticker.volume),
});

export const fetchBinanceQuotes = async (instruments: Instrument[]): Promise<QuoteSnapshot[]> => {
  const tickers = await request<Ticker[]>('ticker/24hr', {
    symbols: JSON.stringify(instruments.map(({ sourceSymbol }) => sourceSymbol)),
  });
  return tickers.map(toQuoteSnapshot);
};

export const fetchBinanceInstruments = async (): Promise<Instrument[]> => {
  const { symbols } = await request<ExchangeInfo>('exchangeInfo', {
    permissions: 'SPOT',
    showPermissionSets: 'false',
    symbolStatus: 'TRADING',
  });
  return symbols.map(({ baseAsset, filters, quoteAsset, symbol }) => ({
    currency: quoteAsset,
    delayMinutes: 0,
    exchange: 'Binance',
    id: symbol,
    market: 'crypto',
    minTick: Number(
      filters.find(({ filterType }) => filterType === 'PRICE_FILTER')?.tickSize ?? 0.01,
    ),
    name: `${baseAsset} / ${quoteAsset}`,
    sourceSymbol: symbol,
    timeZone: 'UTC',
    type: 'crypto',
  }));
};
