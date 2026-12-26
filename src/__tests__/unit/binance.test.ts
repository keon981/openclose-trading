import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  fetchBinanceBars,
  fetchBinanceInstruments,
  toQuoteSnapshot,
} from '../../market/binance.ts';
import type { Instrument, Timeframe } from '../../market/types.ts';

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

  it('should ask for the bars before a time', async () => {
    const getParams = answerWith([]);
    await fetchBinanceBars({ before: 5000, countBack: 1000, instrument: BITCOIN, timeframe: '1M' });
    expect(Object.fromEntries(getParams())).toEqual({
      endTime: '4999',
      interval: '1M',
      limit: '1000',
      symbol: 'BTCUSDT',
    });
  });

  it('should ask for more than one request holds all at once, and put them in order', async () => {
    const hour = 3_600_000;
    const answer = vi.fn<(url: string) => Promise<Response>>(async (url) => {
      const time = Number(new URL(url).searchParams.get('startTime'));
      return Response.json([[time, '1', '1', '1', '1', '1']]);
    });
    vi.stubGlobal('fetch', answer);
    const fetchTimes = async (before: number, timeframe: Timeframe): Promise<number[]> => {
      const query = { before, countBack: 3000, instrument: BITCOIN, timeframe };
      return (await fetchBinanceBars(query)).map(({ time }) => time);
    };
    const before = Date.UTC(2026, 0, 1);
    expect(await fetchTimes(before, '1h')).toEqual([
      before - 3000 * hour,
      before - 2000 * hour,
      before - 1000 * hour,
    ]);
    expect(new URL(answer.mock.calls[1][0]).searchParams.get('endTime')).toBe(
      String(before - 1000 * hour - 1),
    );
    // There is nothing to ask for from before it opened.
    expect(await fetchTimes(before, '1w')).toEqual([Date.UTC(2017, 6, 1)]);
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
