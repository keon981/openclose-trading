import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  fetchBinanceBars,
  fetchBinanceInstruments,
  toQuoteSnapshot,
} from '../../market/binance.ts';
import type { Instrument } from '../../market/types.ts';

const BITCOIN: Instrument = {
  currency: 'USDT',
  delayMinutes: 0,
  exchange: 'Binance',
  id: 'BTCUSDT',
  market: 'crypto',
  minTick: 0.01,
  name: 'BTC / USDT',
  sourceSymbol: 'BTCUSDT',
  timeZone: 'UTC',
  type: 'crypto',
};

const answerWith = (body: unknown, status = 200) => {
  const mock = vi.fn<(url: string) => Promise<Response>>(async () =>
    Response.json(body, { status }),
  );
  vi.stubGlobal('fetch', mock);
  return () => new URL(mock.mock.calls[0][0]).searchParams;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fetchBinanceBars', () => {
  it('should turn the text of a kline into numbers', async () => {
    answerWith([[1000, '1.5', '2.5', '0.5', '2.0', '12.25', 1999, '0', 3]]);
    const bars = await fetchBinanceBars({ countBack: 1, instrument: BITCOIN, timeframe: '1h' });
    expect(bars).toEqual([{ close: 2, high: 2.5, low: 0.5, open: 1.5, time: 1000, volume: 12.25 }]);
  });

  it('should ask for the bars before a time, and never for more than one request holds', async () => {
    const getParams = answerWith([]);
    await fetchBinanceBars({
      before: 5000,
      countBack: 3000,
      instrument: BITCOIN,
      timeframe: '1M',
    });
    expect(Object.fromEntries(getParams())).toEqual({
      endTime: '4999',
      interval: '1M',
      limit: '1000',
      symbol: 'BTCUSDT',
    });
  });

  it('should fail when the exchange refuses', async () => {
    answerWith({ msg: 'Too many requests' }, 429);
    await expect(
      fetchBinanceBars({ countBack: 1, instrument: BITCOIN, timeframe: '1h' }),
    ).rejects.toThrow('Binance answered 429 for klines');
  });
});

describe('fetchBinanceInstruments', () => {
  it('should read the tick from the price filter', async () => {
    answerWith({
      symbols: [
        {
          baseAsset: 'BTC',
          filters: [
            { filterType: 'LOT_SIZE' },
            { filterType: 'PRICE_FILTER', tickSize: '0.01000000' },
          ],
          quoteAsset: 'USDT',
          symbol: 'BTCUSDT',
        },
      ],
    });
    await expect(fetchBinanceInstruments()).resolves.toEqual([BITCOIN]);
  });
});

describe('toQuoteSnapshot', () => {
  it('should read a 24 hour ticker', () => {
    const snapshot = toQuoteSnapshot({
      closeTime: 1000,
      highPrice: '110',
      lastPrice: '105',
      lowPrice: '95',
      openPrice: '100',
      prevClosePrice: '100',
      priceChange: '5',
      priceChangePercent: '5.000',
      symbol: 'BTCUSDT',
      volume: '1234.5',
    });
    expect(snapshot).toEqual({
      change: 5,
      changePercent: 5,
      high: 110,
      id: 'BTCUSDT',
      isMarketClosed: false,
      last: 105,
      low: 95,
      open: 100,
      prevClose: 100,
      time: 1000,
      volume: 1234.5,
    });
  });
});
