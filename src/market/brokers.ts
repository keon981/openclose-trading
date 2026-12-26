import { env } from 'void/env';
import { z } from 'zod';
import { FUBON_BRIDGE_PORT, FUBON_TOKEN_HEADER } from '../../fubon/address.ts';
import { alignToSession, isIntraday, mergeBars, startOfPeriod } from './bars.ts';
import { SourceRefusal } from './source-refusal.ts';
import type { Bar, Instrument, QuoteSnapshot, Timeframe } from './types.ts';

/** Fugle, or Fubon, whose own kit answers in the same format through a program on this computer. */
export interface Broker {
  baseUrl: string;
  headers: Record<string, string>;
  id: 'fubon' | 'fugle';
  name: string;
}

interface CandleRange {
  /** Both days are included, as `2026-12-24`, and less than a year apart. */
  from: string;
  to: string;
}

interface CandleQuery {
  instrument: Pick<Instrument, 'id' | 'type'>;
  isAdjusted?: boolean;
  timeframe: Timeframe;
}

type Budget = 'candles' | 'history';

/** Put here by `fubon/vite-plugin.ts`, new each time the dev server starts. */
declare const __FUBON_BRIDGE_TOKEN__: string;

const MINUTE = 60_000;
const REQUEST_TIMEOUT = 15_000;
/**
 * Requests a minute. Fugle allows 60 of each kind; the quotes, which are asked for elsewhere, get
 * the rest of those of the day.
 */
const BUDGETS: Record<Budget, number> = { candles: 18, history: 55 };
export const QUOTES_A_MINUTE = { fubon: 240, fugle: 40 };

const CODES: Record<string, string> = { '^TWII': 'IX0001', '^TWOII': 'IX0043' };
const LOT = 1000;
const SESSION = { end: '13:30', start: '09:00' };
const INTERVALS: Record<Timeframe, string> = {
  '15m': '15',
  '1M': 'M',
  '1d': 'D',
  '1h': '60',
  '1m': '1',
  '1w': 'W',
  '30m': '30',
  '5m': '5',
};

const CANDLES = z.object({
  data: z.array(
    z.object({
      close: z.number(),
      date: z.string(),
      high: z.number(),
      low: z.number(),
      open: z.number(),
      volume: z.number(),
    }),
  ),
});

/** Times are in microseconds. Prices are missing until the first trade of the day. */
const QUOTE = z.object({
  closePrice: z.number().optional(),
  closeTime: z.number().optional(),
  highPrice: z.number().optional(),
  isClose: z.boolean().optional(),
  lastUpdated: z.number().optional(),
  lowPrice: z.number().optional(),
  openPrice: z.number().optional(),
  previousClose: z.number().optional(),
  referencePrice: z.number().optional(),
  total: z.object({ tradeVolume: z.number().optional() }).optional(),
});

type Candle = z.output<typeof CANDLES>['data'][number];

const getFugle = (): Broker | undefined =>
  env.FUGLE_API_KEY
    ? {
        baseUrl: 'https://api.fugle.tw/marketdata/v1.0/stock',
        headers: { 'X-API-KEY': env.FUGLE_API_KEY },
        id: 'fugle',
        name: '富果',
      }
    : undefined;

const getFubon = (): Broker | undefined =>
  env.FUBON_ID && env.FUBON_API_KEY && env.FUBON_CERT_PATH
    ? {
        baseUrl: `http://127.0.0.1:${FUBON_BRIDGE_PORT}`,
        headers: {
          [FUBON_TOKEN_HEADER]:
            typeof __FUBON_BRIDGE_TOKEN__ === 'undefined' ? '' : __FUBON_BRIDGE_TOKEN__,
        },
        id: 'fubon',
        name: '富邦',
      }
    : undefined;

/** The broker with a key to read past bars from, if there is one. */
export const getHistoryBroker = (): Broker | undefined => getFugle() ?? getFubon();

/** The broker with a key to read prices of the moment from: the one that may be asked more often. */
export const getLiveBroker = (): Broker | undefined => getFubon() ?? getFugle();

/** The broker that bars came from before, if its key is still there. */
export const getBroker = (id: Broker['id']): Broker | undefined =>
  id === 'fugle' ? getFugle() : getFubon();

export const getBrokerCode = (symbol: string): string => CODES[symbol] ?? symbol;

/** When the requests of the last minute were sent. */
const sent: Record<Budget, number[]> = { candles: [], history: [] };

const waitForTurn = async (budget: Budget): Promise<void> => {
  const times = sent[budget];
  while (times.length >= BUDGETS[budget]) {
    const wait = times[0] + MINUTE - Date.now();
    if (wait <= 0) {
      times.shift();
    } else {
      await new Promise((resolve) => {
        setTimeout(resolve, wait);
      });
    }
  }
  times.push(Date.now());
};

const REFUSED = z.object({ reason: z.string() });

/** What a broker answers; null when it has nothing under that path. */
export const askBroker = async (
  { baseUrl, headers, name }: Broker,
  path: string,
): Promise<unknown> => {
  const response = await fetch(`${baseUrl}${path}`, {
    headers,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT),
  });
  switch (response.status) {
    case 401:
    case 403: {
      // The bridge to Fubon knows more.
      const known = REFUSED.safeParse(await response.json().catch(() => null));
      throw new SourceRefusal(known.data?.reason ?? `${name}的金鑰無效或沒有權限`);
    }
    case 404:
      return null;
    case 429:
      throw new SourceRefusal(`${name}已達額度上限`);
    default:
      if (!response.ok) {
        throw new Error(`${name} answered ${response.status} for ${path}`);
      }
      return response.json();
  }
};

/**
 * Bars out of a broker's candles, oldest first. The closing auction comes as a candle of its own,
 * and belongs to the last one. Within a day stocks are counted in lots, and an index in dollars.
 */
export const readCandles = (
  candles: Candle[],
  { instrument, timeframe }: Pick<CandleQuery, 'instrument' | 'timeframe'>,
): Bar[] => {
  const unit = timeframe === '1M' ? 'month' : timeframe === '1w' ? 'week' : 'day';
  const width = Number(INTERVALS[timeframe]) * MINUTE;
  const bars = candles.map(({ date, volume, ...prices }): Bar => {
    if (!isIntraday(timeframe)) {
      return { ...prices, time: startOfPeriod(Date.parse(date), unit), volume };
    }
    const day = date.slice(0, 10);
    const period = {
      end: Date.parse(`${day}T${SESSION.end}+08:00`),
      start: Date.parse(`${day}T${SESSION.start}+08:00`),
    };
    return {
      ...prices,
      time: alignToSession(Date.parse(date), width, [period]),
      volume: instrument.type === 'index' ? 0 : volume * LOT,
    };
  });
  return mergeBars(bars);
};

const fetchCandles = async (
  broker: Broker,
  path: string,
  budget: Budget,
  query: CandleQuery,
): Promise<Bar[]> => {
  await waitForTurn(budget);
  const answer = await askBroker(broker, path);
  return answer === null ? [] : readCandles(CANDLES.parse(answer).data, query);
};

/** Bars of days gone by. Those of today come once the market has closed. */
export const fetchBrokerHistory = (
  broker: Broker,
  query: CandleQuery,
  range: CandleRange,
): Promise<Bar[]> => {
  const { instrument, isAdjusted, timeframe } = query;
  const search = new URLSearchParams({
    ...range,
    sort: 'asc',
    timeframe: INTERVALS[timeframe],
    ...(isAdjusted ? { adjusted: 'true' } : {}),
  });
  const path = `/historical/candles/${getBrokerCode(instrument.id)}?${search}`;
  return fetchCandles(broker, path, 'history', query);
};

/** The bars of the newest trading day, the forming one included. */
export const fetchBrokerToday = (broker: Broker, query: CandleQuery): Promise<Bar[]> => {
  const { instrument, timeframe } = query;
  const path = `/intraday/candles/${getBrokerCode(instrument.id)}?timeframe=${INTERVALS[timeframe]}&sort=asc`;
  return fetchCandles(broker, path, 'candles', query);
};

/** The price of the moment; undefined when the broker has none. Trial matches are left out. */
export const readQuote = (
  answer: unknown,
  { id, type }: Pick<Instrument, 'id' | 'type'>,
): QuoteSnapshot | undefined => {
  const quote = QUOTE.parse(answer);
  const { closePrice: last, closeTime, highPrice, lastUpdated, lowPrice, openPrice } = quote;
  const time = closeTime ?? lastUpdated;
  if (last === undefined || time === undefined) {
    return undefined;
  }
  const prevClose = quote.referencePrice ?? quote.previousClose ?? null;
  const change = prevClose === null ? 0 : last - prevClose;
  const lots = quote.total?.tradeVolume;
  return {
    change,
    changePercent: prevClose ? (change / prevClose) * 100 : 0,
    high: highPrice ?? null,
    id,
    isMarketClosed: quote.isClose ?? false,
    last,
    low: lowPrice ?? null,
    open: openPrice ?? null,
    prevClose,
    time: Math.floor(time / 1000),
    volume: type === 'index' || lots === undefined ? null : lots * LOT,
  };
};

export const fetchBrokerQuotes = async (
  broker: Broker,
  instruments: Instrument[],
): Promise<QuoteSnapshot[]> => {
  const quotes = await Promise.all(
    instruments.map(async (instrument) => {
      const answer = await askBroker(broker, `/intraday/quote/${getBrokerCode(instrument.id)}`);
      return answer === null ? undefined : readQuote(answer, instrument);
    }),
  );
  return quotes.filter((quote) => quote !== undefined);
};
