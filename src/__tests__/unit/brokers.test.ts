import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  askBroker,
  getLiveBroker,
  readCandles,
  readQuote,
  type Broker,
} from '../../market/brokers.ts';

const ENV = vi.hoisted((): Record<string, string> => ({}));
vi.mock('void/env', () => ({ env: ENV }));

const STOCK = { id: '2330', type: 'stock' } as const;
const BROKER: Broker = { baseUrl: 'http://broker', headers: {}, id: 'fugle', name: '富果' };

const toCandle = (date: string, close: number, volume: number) => ({
  close,
  date,
  high: close + 1,
  low: close - 1,
  open: close,
  volume,
});

describe('readCandles', () => {
  it('should put the closing auction in the last bar, and count shares', () => {
    const candles = [
      toCandle('2026-04-23T13:00:00.000+08:00', 2090, 104),
      toCandle('2026-04-23T13:30:00.000+08:00', 2080, 5330),
    ];
    expect(readCandles(candles, { instrument: STOCK, timeframe: '1h' })).toEqual([
      {
        close: 2080,
        high: 2091,
        low: 2079,
        open: 2090,
        time: Date.parse('2026-04-23T13:00+08:00'),
        volume: 5_434_000,
      },
    ]);
  });

  it('should stamp weeks and months with their first day', () => {
    const read = (timeframe: '1M' | '1d' | '1w') =>
      readCandles([toCandle('2026-04-23', 5, 7)], { instrument: STOCK, timeframe })[0];
    expect(read('1d')).toMatchObject({ time: Date.UTC(2026, 3, 23), volume: 7 });
    expect(read('1w').time).toBe(Date.UTC(2026, 3, 20));
    expect(read('1M').time).toBe(Date.UTC(2026, 3, 1));
  });
});

describe('askBroker', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    [401, '富果的金鑰無效或沒有權限'],
    [429, '富果已達額度上限'],
  ])('should say why it refused with %i', async (status, reason) => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status }));
    await expect(askBroker(BROKER, '/x')).rejects.toMatchObject({ reason });
  });

  it('should take not finding anything for no answer', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 404 }));
    expect(await askBroker(BROKER, '/x')).toBeNull();
  });
});

describe('getLiveBroker', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    for (const key of Object.keys(ENV)) {
      delete ENV[key];
    }
  });

  it('should show the bridge to Fubon the token of this run', () => {
    Object.assign(ENV, { FUBON_API_KEY: 'key', FUBON_CERT_PATH: 'cert', FUBON_ID: 'id' });
    vi.stubGlobal('__FUBON_BRIDGE_TOKEN__', 'token');
    expect(getLiveBroker()).toMatchObject({
      headers: { 'x-fubon-bridge-token': 'token' },
      id: 'fubon',
    });
  });
});

describe('readQuote', () => {
  const ANSWER = {
    closePrice: 568,
    closeTime: 1685338200000000,
    highPrice: 574,
    isClose: true,
    lowPrice: 564,
    openPrice: 574,
    previousClose: 571,
    referencePrice: 566,
    total: { tradeVolume: 54538 },
  };

  it('should measure from the reference price and count shares', () => {
    expect(readQuote(ANSWER, STOCK)).toEqual({
      change: 2,
      changePercent: (2 / 566) * 100,
      high: 574,
      id: '2330',
      isMarketClosed: true,
      last: 568,
      low: 564,
      open: 574,
      prevClose: 566,
      time: 1685338200000,
      volume: 54_538_000,
    });
  });

  it('should have none before the first trade, and no volume for an index', () => {
    expect(readQuote({ referencePrice: 566 }, STOCK)).toBeUndefined();
    expect(readQuote(ANSWER, { id: '^TWII', type: 'index' })?.volume).toBeNull();
  });
});
