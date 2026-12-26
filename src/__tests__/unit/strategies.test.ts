import type { IndicatorConfig, IndicatorOutput } from '@tradecanvas/chart';
import { describe, expect, it } from 'vite-plus/test';
import { BacktestStore, type StrategyResult } from '../../chart/backtest-store.ts';
import { STRATEGIES } from '../../chart/strategies.ts';
import type { OrderMark } from '../../chart/order-marks.ts';
import { createStrategy } from '../../chart/strategy-indicator.ts';
import type { Order } from '../../market/backtest.ts';
import type { Bar } from '../../market/types.ts';
import { BTC_PERP_30M } from '../__mocks__/btc-perp-30m.ts';
import { CLOSED_CHART } from '../__mocks__/chart-context.ts';

const DAY = 24 * 60 * 60_000;
const START = Date.UTC(2026, 0, 1);

/** Bars that open and close at one price: an order is filled at the close of the next. */
const makeBars = (closes: number[]): Bar[] =>
  closes.map((close, index) => ({
    close,
    high: close,
    low: close,
    open: close,
    time: START + index * DAY,
    volume: 1,
  }));

/** The orders' bars are counted from the start of the period, the marks' from that of the chart. */
const run = (
  id: string,
  bars: Bar[],
  params: IndicatorConfig['params'] = {},
  symbol: IndicatorConfig['symbol'] = { currency: 'USD', symbol: 'TEST', type: 'stock' },
): {
  marks: OrderMark[];
  orders: Order[];
  output: IndicatorOutput;
  result: StrategyResult | undefined;
} => {
  const definition = STRATEGIES.find((strategy) => strategy.id === id);
  if (!definition) {
    throw new Error(`No strategy ${id}`);
  }
  const store = new BacktestStore();
  const output = createStrategy(definition, store, CLOSED_CHART).calculate(bars, {
    id,
    instanceId: 'one',
    interval: '1d',
    params,
    symbol,
  });
  const result = store.getSnapshot().get('one');
  const marks = (output.meta?.marks ?? []) as OrderMark[];
  return { marks, orders: result?.backtest.orders ?? [], output, result };
};

const describeOrders = (orders: Pick<Order, 'bar' | 'note'>[]): [number, string][] =>
  orders.map(({ bar, note }) => [bar, note]);

/** Up from the fourth bar and down from the eighth. */
const HILL = makeBars([10, 10, 10, 10, 12, 14, 16, 18, 14, 10, 8, 6, 6, 6]);
const CROSS = { fast: 1, slow: 3 };
/** Enough bars for a slow line of eight to start with. */
const FLAT = Array.from({ length: 8 }, () => 10);

describe('the strategies', () => {
  it('should each have an id of their own and run on their defaults', () => {
    expect(new Set(STRATEGIES.map(({ id }) => id)).size).toBe(STRATEGIES.length);
    for (const { id } of STRATEGIES) {
      const { output, result } = run(id, HILL);
      expect(output.series).toHaveLength(HILL.length);
      expect(result).toMatchObject({ bars: 14, symbol: 'TEST', timeframe: '1d', timeZone: 'UTC' });
    }
  });

  it('should each put 15% of what the account is worth by then in a trade', () => {
    const counts = STRATEGIES.map(({ id }) => {
      const { result } = run(id, BTC_PERP_30M);
      const { equity, trades } = result?.backtest ?? { equity: [], trades: [] };
      const worths = trades.map(({ entry, quantity }) => {
        const worth = equity[entry.bar - 1].equity;
        expect(quantity * BTC_PERP_30M[entry.bar - 1].close).toBeCloseTo(worth * 0.15, 6);
        return worth;
      });
      return new Set(worths).size;
    });
    expect(counts.filter((count) => count > 1).length).toBeGreaterThan(5);
  });

  it('should put the same money in every trade when that is asked for', () => {
    const { result } = run('ma-cross-strategy', BTC_PERP_30M, { tradeUnit: '初始資金 %' });
    const { trades } = result?.backtest ?? { trades: [] };
    expect(trades.length).toBeGreaterThan(5);
    for (const { entry, quantity } of trades) {
      expect(quantity * BTC_PERP_30M[entry.bar - 1].close).toBeCloseTo(150_000, 6);
    }
  });

  it('should each be tested from 2015 on, on what came before as well', () => {
    const before = makeBars(HILL.map(({ close }) => close)).map((bar, index) => ({
      ...bar,
      time: Date.UTC(2014, 11, 27) + index * DAY,
    }));
    for (const { id } of STRATEGIES) {
      const { output, result } = run(id, before);
      expect(output.series).toHaveLength(14);
      expect(result).toMatchObject({ bars: 9, barsBefore: 5, from: Date.UTC(2015, 0, 1) });
      expect(result?.backtest.equity).toHaveLength(9);
    }
  });

  it('should do nothing without bars or a symbol', () => {
    expect(run('ma-cross-strategy', []).result).toBeUndefined();
    const store = new BacktestStore();
    const strategy = createStrategy(STRATEGIES[0], store, CLOSED_CHART);
    strategy.calculate(HILL, { id: STRATEGIES[0].id, instanceId: 'one', params: {} });
    expect(store.getSnapshot().size).toBe(0);
  });

  it('should offer alerts on its lines and orders, and on nothing kept for its looks', () => {
    const { output } = run('x48-strategy', HILL, { fastLength: 1, slowLength: 3 });
    const point = output.series?.at(-1) ?? {};
    expect(Object.keys(point)).toEqual(expect.arrayContaining(['bought', 'fast', 'slow', 'sold']));
    expect(Object.keys(point)).not.toContain('paint');
    expect(point.paint).toBeDefined();
  });

  it('should forget a strategy that is taken off the chart', () => {
    const store = new BacktestStore();
    const strategy = createStrategy(STRATEGIES[0], store, CLOSED_CHART);
    const config = {
      id: STRATEGIES[0].id,
      instanceId: 'one',
      interval: '1d',
      params: {},
      symbol: { symbol: 'TEST' },
    };
    let changes = 0;
    const stop = store.subscribe(() => (changes += 1));
    strategy.calculate(HILL, config);
    expect(store.getSnapshot().size).toBe(1);
    strategy.release?.(config);
    strategy.release?.(config);
    expect(store.getSnapshot().size).toBe(0);
    expect(changes).toBe(2);
    stop();
  });
});

describe('a classic strategy', () => {
  it('should turn round at each crossing', () => {
    const { orders } = run('ma-cross-strategy', HILL, CROSS);
    expect(describeOrders(orders)).toEqual([
      [5, '做多'],
      [9, '做空'],
    ]);
  });

  it('should only leave at the other signal when it trades one side', () => {
    const long = run('ma-cross-strategy', HILL, { ...CROSS, direction: '只做多' });
    expect(describeOrders(long.orders)).toEqual([
      [5, '做多'],
      [9, '出場'],
    ]);
    const short = run('ma-cross-strategy', HILL, { ...CROSS, direction: '只做空' });
    expect(describeOrders(short.orders)).toEqual([[9, '做空']]);
  });

  it('should trade on the days set alone, on lines that go further back', () => {
    const late = run('ma-cross-strategy', HILL, { ...CROSS, startDate: '2026-01-06' });
    expect(late.result).toMatchObject({ bars: 9, barsBefore: 5, from: HILL[5].time });
    expect(describeOrders(late.orders)).toEqual([[4, '做空']]);
    expect(describeOrders(late.marks)).toEqual([[9, '做空']]);
    expect(late.output.series?.map((point) => point?.sold)).toEqual(
      HILL.map((_bar, index) => (index === 9 ? 1 : 0)),
    );
    expect(late.output.series?.[4]).toMatchObject({ fast: 12 });

    const early = run('ma-cross-strategy', HILL, { ...CROSS, endDate: '2026-01-07' });
    expect(early.result).toMatchObject({ bars: 7, lastClose: 16, to: HILL[6].time });
    expect(describeOrders(early.orders)).toEqual([[5, '做多']]);
    // Still held at the end, at the last close of the days set.
    expect(early.result?.backtest.trades[0]).toMatchObject({ exit: null });
    expect(early.result?.backtest.trades[0].profitPercent).toBeCloseTo((16 / 14 - 1) * 100, 10);
  });

  it('should take a day left out as no limit, and stand days without any bars', () => {
    const whole = run('ma-cross-strategy', HILL, { ...CROSS, startDate: '' });
    expect(whole.orders).toHaveLength(2);
    expect(whole.result).toMatchObject({ barsBefore: 0, hasStart: false });
    const { output, result } = run('ma-cross-strategy', HILL, { ...CROSS, endDate: '2025-06-30' });
    expect(result).toMatchObject({ bars: 0, barsBefore: 0, from: undefined, to: undefined });
    expect(result?.backtest.orders).toEqual([]);
    expect(output.series).toHaveLength(14);
    const ahead = run('ma-cross-strategy', HILL, { ...CROSS, startDate: '2030-01-01' });
    expect(ahead.result).toMatchObject({ bars: 0, barsBefore: 14 });
  });

  it('should take its profit and stop its loss so far from the entry', () => {
    const profit = run('ma-cross-strategy', HILL, { ...CROSS, takeProfit: '10' });
    expect(profit.orders[1]).toMatchObject({ bar: 6, note: '停利', price: 16 });
    const loss = run('ma-cross-strategy', HILL, { ...CROSS, direction: '只做多', stopLoss: '1' });
    expect(loss.orders[1]).toMatchObject({ bar: 9, note: '出場' });
  });

  it("should charge the broker's fee set for futures besides the market's tax", () => {
    const futures = { currency: 'TWD', pointValue: 200, symbol: 'TXF1!', type: 'futures' };
    const size = { ...CROSS, tradeSize: '1', tradeUnit: '數量' };
    const getCosts = (params: IndicatorConfig['params'], symbol = futures): number =>
      run('ma-cross-strategy', HILL, { ...size, ...params }, symbol).result?.backtest.trades[0]
        .costs ?? 0;
    const value = (14 + 10) * 200;
    expect(getCosts({})).toBeCloseTo(value * 0.00002, 10);
    expect(getCosts({ feePercent: '0.01' })).toBeCloseTo(value * 0.00012, 10);
    const custom = { costs: '自訂', feePercent: '0.01', taxPercent: '0.002' };
    expect(getCosts(custom)).toBeCloseTo(value * 0.00012, 10);
    expect(getCosts({ costs: '不計', feePercent: '1' })).toBe(0);
    // Not where the market has a fee of its own.
    const stock = { ...futures, pointValue: 1, type: 'stock' };
    expect(getCosts({ feePercent: '5' }, stock)).toBeCloseTo((24 * 0.1425 + 10 * 0.3) / 100, 10);
  });

  it('should say so when it does not know what a futures contract is worth', () => {
    const futures = { currency: 'USD', symbol: 'ZC=F', type: 'futures' };
    expect(run('ma-cross-strategy', HILL, CROSS, futures).result?.note).toContain('合約乘數不明');
    const known = { ...futures, pointValue: 50 };
    expect(run('ma-cross-strategy', HILL, CROSS, known).result?.note).toBeUndefined();
  });

  it('should round entries by the market only when it is asked to', () => {
    const buy = (orderRounding: string | undefined, symbol: IndicatorConfig['symbol']): number =>
      run(
        'ma-cross-strategy',
        HILL,
        {
          ...CROSS,
          tradeSize: '17,500',
          tradeUnit: '金額',
          ...(orderRounding && { orderRounding }),
        },
        symbol,
      ).orders[0]?.quantity;
    const stock = { currency: 'TWD', symbol: '2330', type: 'stock' };
    const foreign = { currency: 'USD', symbol: 'AAPL', type: 'stock' };
    const futures = { currency: 'TWD', pointValue: 50, symbol: 'MXF1!', type: 'futures' };
    const crypto = { currency: 'USDT', symbol: 'BTCUSDT', type: 'crypto' };
    const list = (rounding?: string) =>
      [stock, foreign, futures, crypto].map((symbol) => buy(rounding, symbol));
    // Decided on at a close of 12.
    const exact = 17_500 / 12;
    expect(list()).toEqual([exact, exact, 17_500 / (12 * 50), exact]);
    expect(list('依市場（整股／整口）')).toEqual([1_458, 1_458, 29, exact]);
    expect(list('台股整張（1,000 股）')).toEqual([1_000, 1_458, 29, exact]);
  });

  it('should ask for the margin set', () => {
    const futures = { currency: 'TWD', pointValue: 50, symbol: 'MXF1!', type: 'futures' };
    const stock = { currency: 'USD', pointValue: 1, symbol: 'AAPL', type: 'stock' };
    const buy = (params: IndicatorConfig['params'], symbol = futures): number =>
      run(
        'ma-cross-strategy',
        HILL,
        { ...CROSS, costs: '不計', tradeSize: '9,000,000', tradeUnit: '金額', ...params },
        symbol,
      ).orders[0].quantity;
    expect(buy({})).toBe(15_000);
    // A million for contracts of 175,250 each, whatever the price.
    expect(buy({ marginMode: '依市場預設' })).toBeCloseTo(1_000_000 / 175_250, 10);
    expect(buy({ marginMode: '依市場預設' }, stock)).toBeCloseTo(1_000_000 / 14, 6);
    const half = { marginMode: '自訂百分比 %', marginPercent: '50' };
    expect(buy(half, stock)).toBeCloseTo(2_000_000 / 14, 6);
  });

  it('should never ask for more to keep a trade than to open it', () => {
    const bars = makeBars([10, 10, 10, 10, 12, 14, 16, 18, 13, 13]);
    const { result } = run('ma-cross-strategy', bars, {
      ...CROSS,
      maintenanceMarginPercent: '90',
      marginMode: '自訂百分比 %',
      marginPercent: '10',
      tradeSize: '7,000,000',
      tradeUnit: '金額',
    });
    // Opened at 14 on the sixth bar for eight times the account. To keep 90% would end it there.
    expect(result?.backtest.trades[0]).toMatchObject({
      entry: { bar: 5, price: 14 },
      exit: { bar: 8, note: '保證金不足強平' },
    });
  });

  it('should trade by the account where a layout holds a unit of another name', () => {
    const old = run('ma-cross-strategy', HILL, { ...CROSS, tradeUnit: '權益 %' });
    expect(old.orders).toHaveLength(2);
    expect(old.orders).toEqual(run('ma-cross-strategy', HILL, CROSS).orders);
  });

  it('should trade with the money and at the costs set', () => {
    const { result } = run('ma-cross-strategy', HILL, {
      ...CROSS,
      capital: '1,400',
      costs: '自訂',
      feePercent: '1',
      slippage: '100',
      tradeSize: '1',
      tradeUnit: '數量',
    });
    expect(result?.capital).toBe(1400);
    expect(result?.backtest.trades[0]).toMatchObject({ entry: { price: 15 }, quantity: 1 });
    expect(result?.backtest.trades[0].costs).toBeCloseTo((15 + 9) / 100, 10);
  });

  it('should buy KD crossings that are low and sell those that are high', () => {
    const down = [100, 90, 80, 70, 60, 50, 40, 30, 20];
    const up = [23, 40, 50, 60, 70, 80, 90, 100, 110];
    const valley = makeBars([...down, ...up, 106, 90]);
    // K is 12 as it crosses on bar 9, and 84 on bar 18.
    expect(describeOrders(run('kd-strategy', valley, { period: 3 }).orders)).toEqual([
      [10, '做多'],
      [19, '做空'],
    ]);
    const strict = { overbought: 90, oversold: 10, period: 3 };
    expect(run('kd-strategy', valley, strict).orders).toEqual([]);
  });

  it('should enter on a break of the longer channel and leave on one of the shorter', () => {
    const { orders } = run('channel-strategy', HILL, { entry: 4, exit: 2 });
    expect(describeOrders(orders)).toEqual([
      [5, '做多'],
      [9, '出場'],
      [10, '做空'],
    ]);
  });

  it('should buy as the price comes back into the bands from below', () => {
    const dip = makeBars([10, 10.4, 9.8, 10.2, 9.9, 6, 9, 10, 10.2, 14, 11, 10]);
    const { orders } = run('bollinger-strategy', dip, { length: 5, width: 1.5 });
    expect(describeOrders(orders)).toEqual([
      [7, '做多'],
      [11, '做空'],
    ]);
  });
});

describe('the X48 strategy', () => {
  const settings = { fastLength: 1, slowLength: 3 };

  it('should go long and short at the crossings, with the capital of the others', () => {
    const { orders, result } = run('x48-strategy', HILL, settings);
    expect(describeOrders(orders)).toEqual([
      [5, 'Long'],
      [9, 'Short'],
    ]);
    expect(orders[0].quantity).toBeCloseTo((1_000_000 * 0.15) / 12, 10);
    expect(result?.capital).toBe(1_000_000);
    expect(result?.backtest.trades[0].costs).toBe(0);
  });

  it('should only sell what it holds in spot mode', () => {
    const { orders } = run('x48-strategy', HILL, { ...settings, isSpotOnly: true });
    expect(describeOrders(orders)).toEqual([
      [5, 'Long'],
      [9, '🎃'],
    ]);
  });

  it('should leave a long early where the fast line falls below the middle one', () => {
    const dip = makeBars([...FLAT, 14, 18, 22, 26, 23, 24, 25, 26]);
    const { orders } = run('x48-strategy', dip, {
      fastLength: 1,
      isMiddleUsed: true,
      middleLength: 2,
      slowLength: 8,
    });
    expect(describeOrders(orders)).toEqual([
      [9, 'Long'],
      [13, '🎃'],
    ]);
  });

  it('should leave when the price turns back by the callback', () => {
    const { orders } = run('x48-strategy', makeBars([...FLAT, 12, 14, 16, 18, 14, 16, 16]), {
      callbackPercent: 20,
      fastLength: 1,
      isCallbackUsed: true,
      slowLength: 8,
    });
    expect(describeOrders(orders)).toEqual([
      [9, 'Long'],
      [13, '❇️CALLBACK❇️'],
    ]);
  });

  it("should take its profit under the script's own names", () => {
    const { orders } = run('x48-strategy', HILL, { ...settings, stopLoss: 5, takeProfitLong: 10 });
    expect(orders[1]).toMatchObject({ bar: 6, note: 'TP💚L', price: 16 });
    const off = run('x48-strategy', HILL, { ...settings, isProtected: false, takeProfitLong: 10 });
    expect(off.orders[1].note).toBe('Short');
  });

  it('should draw the swings a bar after they are confirmed, and back where they were', () => {
    const { output } = run('x48-strategy', HILL, { swingLeft: 2, swingRight: 2 });
    const read = (key: string): (number | null | undefined)[] =>
      (output.series ?? []).map((point) => point?.[key]);
    // The high of bar 7 is known at bar 9.
    expect(read('high').indexOf(18)).toBe(10);
    expect(read('highEarly').indexOf(18)).toBe(7);
    // The latest low that held is the last of the flat bars.
    expect(read('stop').filter((price) => price !== undefined)).toEqual([10]);
    expect(output.series?.at(-1)?.stop).toBe(10);
  });
});
