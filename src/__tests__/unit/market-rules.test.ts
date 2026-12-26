import { computePriceLimits, priceStepAt } from '@tradecanvas/chart';
import { describe, expect, it } from 'vite-plus/test';
import { getMarketConfig, getPriceStep, toSymbolInfo } from '../../chart/market-rules.ts';
import { TAIWAN_FUTURES } from '../../market/taiwan-futures.ts';
import type { Instrument } from '../../market/types.ts';

const TAIWAN_STOCK: Instrument = {
  currency: 'TWD',
  delayMinutes: 20,
  exchange: 'TWSE',
  id: '2330',
  market: 'tw',
  minTick: 0.01,
  name: '台積電',
  sourceSymbol: '2330.TW',
  timeZone: 'Asia/Taipei',
  type: 'stock',
};

const CRYPTO: Instrument = {
  currency: 'USDT',
  delayMinutes: 0,
  exchange: 'Binance',
  id: 'PEPEUSDT',
  market: 'crypto',
  minTick: 1e-8,
  name: 'PEPE / USDT',
  sourceSymbol: 'PEPEUSDT',
  timeZone: 'UTC',
  type: 'crypto',
};

describe('getPriceStep', () => {
  it('should widen with the price of a Taiwan stock', () => {
    const steps = [9.99, 10, 50, 999, 1000].map((price) => getPriceStep(TAIWAN_STOCK, price));
    expect(steps).toEqual([0.01, 0.05, 0.1, 1, 5]);
  });

  it('should give a fund its own steps', () => {
    const fund = { ...TAIWAN_STOCK, type: 'etf' };
    expect([49.99, 50].map((price) => getPriceStep(fund, price))).toEqual([0.01, 0.05]);
  });

  it('should be the tick anywhere else', () => {
    expect(getPriceStep(CRYPTO, 50_000)).toBe(1e-8);
    expect(getPriceStep(undefined, 50_000)).toBe(0.01);
  });
});

describe('getMarketConfig', () => {
  it("should round a stock's limits inwards to the price step, as the exchange does", () => {
    // The example of the exchange's own trading rules.
    expect(computePriceLimits(40.6, getMarketConfig(TAIWAN_STOCK))).toMatchObject({
      ceiling: 44.65,
      floor: 36.55,
    });
    expect(computePriceLimits(2065, getMarketConfig(TAIWAN_STOCK))).toMatchObject({
      ceiling: 2270,
      floor: 1860,
    });
  });

  it('should widen the price step with the price', () => {
    const config = getMarketConfig(TAIWAN_STOCK);
    const steps = [9.99, 10, 50, 100, 500, 1000].map((price) => priceStepAt(price, config));
    expect(steps).toEqual([0.01, 0.05, 0.1, 0.5, 1, 5]);
  });

  it('should give a fund its own steps and no limits', () => {
    const config = getMarketConfig({ ...TAIWAN_STOCK, id: '0050', type: 'etf' });
    expect(computePriceLimits(89.25, config)).toBeNull();
    expect(priceStepAt(49.99, config)).toBe(0.01);
    expect(priceStepAt(50, config)).toBe(0.05);
  });

  it.each([
    ['etf', 0.05, false],
    ['bond_etf', 0.05, false],
    ['etn', 0.05, false],
    ['reit', 0.05, true],
    ['stock', 0.1, true],
    ['preferred', 0.1, true],
    ['tdr', 0.1, true],
  ] as const)('should give a %s a step of %f at 50, and limits: %s', (type, step, isLimited) => {
    const instrument = { ...TAIWAN_STOCK, type };
    const config = getMarketConfig(instrument);
    expect(config).toMatchObject({ type: 'stock', volumeUnit: 1000 });
    expect([priceStepAt(50, config), getPriceStep(instrument, 50)]).toEqual([step, step]);
    expect(computePriceLimits(50, config) !== null).toBe(isLimited);
  });

  it('should give an index no steps, lots or limits', () => {
    const config = getMarketConfig({ ...TAIWAN_STOCK, id: '^TWOII', type: 'index' });
    expect(config.volumeUnit).toBeUndefined();
    expect(config.priceSteps).toBeUndefined();
    expect(config.priceLimits).toBeUndefined();
  });

  it('should know what a point of a futures contract is worth', () => {
    const worth = TAIWAN_FUTURES.map((item) => [item.id, getMarketConfig(item).contractMultiplier]);
    expect(Object.fromEntries(worth)).toMatchObject({
      'EXF1!': 4000,
      'FXF1!': 1000,
      'MXF1!': 50,
      'TMF1!': 10,
      'TXF1!': 200,
      'TXFD1!': 200,
    });
    expect(getMarketConfig(TAIWAN_STOCK).contractMultiplier).toBeUndefined();
  });

  it('should know what a point of the listed US futures is worth', () => {
    const getWorth = (id: string): number | undefined =>
      getMarketConfig({ ...TAIWAN_STOCK, currency: 'USD', id, market: 'futures', type: 'futures' })
        .contractMultiplier;
    const ids = ['BTC', 'CL', 'ES', 'GC', 'HG', 'NG', 'NQ', 'RTY', 'SI', 'YM'];
    expect(ids.map((id) => getWorth(`${id}=F`))).toEqual([
      5, 1000, 50, 100, 25_000, 10_000, 20, 50, 5000, 5,
    ]);
    expect(getWorth('ZC=F')).toBeUndefined();
  });

  it('should read the decimals from the tick, however small', () => {
    expect(getMarketConfig(CRYPTO).pricePrecision).toBe(8);
    expect(getMarketConfig({ ...CRYPTO, minTick: 0.25 }).pricePrecision).toBe(2);
    expect(getMarketConfig({ ...CRYPTO, minTick: 1 }).pricePrecision).toBe(0);
  });
});

describe('toSymbolInfo', () => {
  it('should carry the delay and the trading hours', () => {
    expect(toSymbolInfo(TAIWAN_STOCK)).toMatchObject({
      delayMinutes: 20,
      description: '台積電',
      sessions: [{ days: [1, 2, 3, 4, 5], end: '13:30', start: '09:00' }],
      symbol: '2330',
    });
  });

  it('should leave the hours out for a market that never closes', () => {
    expect(toSymbolInfo(CRYPTO)).not.toHaveProperty('sessions');
  });

  it('should name the decimals of the smallest tick', () => {
    expect(toSymbolInfo(CRYPTO).pricePrecision).toBe(8);
  });
});
