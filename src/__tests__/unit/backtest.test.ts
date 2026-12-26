import { describe, expect, it } from 'vite-plus/test';
import {
  runBacktest,
  type AccountRules,
  type Decision,
  type Strategy,
} from '../../market/backtest.ts';
import { summarizeAccount, summarizeTrades } from '../../market/backtest-report.ts';
import type { Bar } from '../../market/types.ts';

const RULES: AccountRules = {
  capital: 10_000,
  feePercent: 0,
  getSlippage: () => 0,
  pointValue: 1,
  size: { amount: 10, unit: 'units' },
  taxPercent: 0,
};
const DAY = 24 * 60 * 60_000;

/** Daily bars from [open, high, low, close]. */
const createBars = (...prices: [number, number, number, number][]): Bar[] =>
  prices.map(([open, high, low, close], index) => ({
    close,
    high,
    low,
    open,
    time: Date.UTC(2020, 0, 1) + index * DAY,
    volume: 1000,
  }));

const flat = (price: number): [number, number, number, number] => [price, price, price, price];

/** Decides what is listed for each bar. */
const follow =
  (decisions: Record<number, Decision>): Strategy =>
  (index) =>
    decisions[index];

const LONG: Decision = { enter: { note: 'Long', side: 'long' } };
const SHORT: Decision = { enter: { note: 'Short', side: 'short' } };

describe('runBacktest', () => {
  it('should fill a market order at the open of the next bar', () => {
    const { orders, trades } = runBacktest(
      createBars(flat(100), [102, 105, 101, 104], [108, 110, 107, 109]),
      follow({ 0: LONG, 1: { exit: { note: 'Out', side: 'long' } } }),
      RULES,
    );
    expect(orders).toEqual([
      { bar: 1, isBuy: true, isEntry: true, note: 'Long', price: 102, quantity: 10 },
      { bar: 2, isBuy: false, isEntry: false, note: 'Out', price: 108, quantity: 10 },
    ]);
    expect(trades).toHaveLength(1);
    expect(trades[0]).toMatchObject({ profit: 60, runUp: 60 });
  });

  it("should measure the drawdown as TradingView's own example does", () => {
    // From the help page "Max drawdown (intrabar)": 44 shares long, turned round to 45 short.
    const bars = createBars(
      flat(34.08),
      [34.08, 34.5, 33.55, 34],
      [31, 31.9, 30.67, 31.5],
      [31.81, 34.29, 31.5, 33],
      [33.5, 35.34, 33, 35],
    );
    const sizes = [44, 45];
    let account = { ...RULES, size: { amount: sizes[0], unit: 'units' as const } };
    const first = runBacktest(bars.slice(0, 2), follow({ 0: LONG }), account);
    expect(first.maxDrawdown).toBeCloseTo(23.32, 2);
    const second = runBacktest(bars.slice(0, 3), follow({ 0: LONG }), account);
    expect(second.maxDrawdown).toBeCloseTo(150.04, 2);

    account = { ...RULES, size: { amount: 45, unit: 'units' } };
    const turned = runBacktest(bars, follow({ 0: LONG, 2: SHORT }), account);
    const lost = (34.08 - 31.81) * 45;
    expect(turned.trades[0].profit).toBeCloseTo(-lost, 2);
    expect(turned.maxDrawdown).toBeCloseTo(lost + 45 * (35.34 - 31.81), 2);
  });

  it('should turn a position round in one order', () => {
    const { orders, trades } = runBacktest(
      createBars(flat(100), flat(100), flat(90), flat(80)),
      follow({ 0: LONG, 1: SHORT }),
      RULES,
    );
    expect(orders[1]).toEqual({
      bar: 2,
      isBuy: false,
      isEntry: true,
      note: 'Short',
      price: 90,
      quantity: 20,
    });
    expect(trades.map(({ profit }) => profit)).toEqual([-100, 100]);
    expect(trades[1].exit).toBeNull();
  });

  it('should leave a position alone when it is told to open the same', () => {
    const { orders } = runBacktest(
      createBars(flat(100), flat(100), flat(100)),
      follow({ 0: LONG, 1: LONG }),
      RULES,
    );
    expect(orders).toHaveLength(1);
  });

  it('should take the nearer end of a bar first when both protective orders are met', () => {
    const protect: Decision = {
      stopLoss: { note: 'SL', price: 95 },
      takeProfit: { note: 'TP', price: 105 },
    };
    const run = (bar: [number, number, number, number]): string | undefined =>
      runBacktest(createBars(flat(100), flat(100), bar), follow({ 0: LONG, 1: protect }), RULES)
        .trades[0].exit?.note;
    expect(run([102, 106, 94, 100])).toBe('TP');
    expect(run([98, 106, 94, 100])).toBe('SL');
    expect(run([100, 104, 96, 100])).toBeUndefined();
  });

  it('should fill a protective order at the open when the price jumps over it', () => {
    const stop: Decision = { stopLoss: { note: 'SL', price: 95 } };
    const { trades } = runBacktest(
      createBars(flat(100), flat(100), [90, 97, 85, 96]),
      follow({ 0: LONG, 1: stop }),
      RULES,
    );
    expect(trades[0]).toMatchObject({
      drawdown: 100,
      exit: { note: 'SL', price: 90 },
      profit: -100,
    });
  });

  it('should not protect a trade on the bar it is opened on', () => {
    const stop: Decision = { ...LONG, stopLoss: { note: 'SL', price: 95 } };
    const { trades } = runBacktest(
      createBars(flat(100), [100, 100, 90, 99]),
      follow({ 0: stop }),
      RULES,
    );
    expect(trades[0].exit).toBeNull();
  });

  it('should charge the fee on both orders, the tax on the sale and the slippage on each', () => {
    const { trades } = runBacktest(
      createBars(flat(100), flat(100), flat(110)),
      follow({ 0: LONG, 1: { exit: { note: 'Out', side: 'long' } } }),
      { ...RULES, feePercent: 0.1, getSlippage: () => 1, taxPercent: 0.3 },
    );
    const costs = (101 * 10 * 0.1 + 109 * 10 * 0.4) / 100;
    expect(trades[0].costs).toBeCloseTo(costs, 10);
    expect(trades[0].profit).toBeCloseTo(80 - costs, 10);
  });

  it('should size an entry by the close it is decided on', () => {
    const bars = createBars(flat(50), flat(40), flat(40));
    const buy = (size: AccountRules['size']): number =>
      runBacktest(bars, follow({ 0: LONG }), { ...RULES, pointValue: 2, size }).orders[0].quantity;
    expect(buy({ amount: 15, unit: 'capital' })).toBe(15);
    expect(buy({ amount: 20, unit: 'cash' })).toBe(0.2);
    expect(buy({ amount: 50, unit: 'percent' })).toBe(50);
    expect(buy({ amount: 3, unit: 'units' })).toBe(3);
  });

  it('should put the same money in every trade by the capital, and more or less by the account', () => {
    const bars = createBars(flat(100), flat(100), flat(200), flat(200));
    const decisions = { 0: LONG, 1: { exit: { note: 'Out', side: 'long' } }, 2: LONG } as const;
    const list = (unit: AccountRules['size']['unit']): number[] =>
      runBacktest(bars, follow(decisions), { ...RULES, size: { amount: 15, unit } }).trades.map(
        ({ quantity }) => quantity,
      );
    // The first trade makes 1,500: 15% is then 1,500 of the capital, and 1,725 of the account.
    expect(list('capital')).toEqual([15, 7.5]);
    expect(list('percent')).toEqual([15, 8.625]);
  });

  it('should close a trade that has used up the account, and open no more', () => {
    const all = { ...RULES, size: { amount: 100, unit: 'percent' as const } };
    const bars = createBars(flat(100), flat(100), [150, 260, 140, 250], flat(50), flat(50));
    const run = (rules: AccountRules, decisions: Record<number, Decision> = {}) =>
      runBacktest(bars, follow({ 0: SHORT, 2: LONG, ...decisions }), rules);

    const ruined = run(all);
    expect(ruined.trades).toHaveLength(1);
    expect(ruined.trades[0]).toMatchObject({ exit: { bar: 2, note: '資金歸零', price: 200 } });
    expect(ruined.equity.at(-1)?.equity).toBe(0);
    expect(ruined.maxDrawdownPercent).toBe(100);

    const withCosts = run({ ...all, feePercent: 1, taxPercent: 1 });
    expect(withCosts.equity.at(-1)?.equity).toBeCloseTo(0, 8);

    const stopped = run(all, { 1: { stopLoss: { note: 'SL', price: 180 } } });
    expect(stopped.trades[0].exit).toMatchObject({ note: 'SL', price: 180 });
    expect(stopped.trades).toHaveLength(2);
  });

  it('should turn a position round only as it was when the bar opened', () => {
    const both: Decision = { ...LONG, exit: { note: 'Out', side: 'long' } };
    const { orders } = runBacktest(
      createBars(flat(100), flat(100), flat(100)),
      follow({ 0: LONG, 1: both }),
      RULES,
    );
    expect(orders.map(({ note }) => note)).toEqual(['Long', 'Out']);
  });

  it('should tax purchases as well where the market does', () => {
    const bars = createBars(flat(100), flat(100), flat(200));
    const decide = follow({ 0: LONG, 1: { exit: { note: 'Out', side: 'long' } } });
    const taxed = { ...RULES, taxPercent: 1 };
    expect(runBacktest(bars, decide, taxed).trades[0].costs).toBeCloseTo(20, 10);
    const both = runBacktest(bars, decide, { ...taxed, isBuyTaxed: true });
    expect(both.trades[0].costs).toBeCloseTo(30, 10);
  });

  it('should not turn round once closing has used up the account', () => {
    // Worth 5,000 at the close it is decided on, and less than nothing at the open it is filled at.
    const { equity, orders, trades } = runBacktest(
      createBars(flat(100), flat(100), flat(150), flat(250), flat(250)),
      follow({ 0: SHORT, 2: LONG }),
      { ...RULES, size: { amount: 100, unit: 'units' } },
    );
    expect(orders).toEqual([
      { bar: 1, isBuy: false, isEntry: true, note: 'Short', price: 100, quantity: 100 },
      { bar: 3, isBuy: true, isEntry: false, note: 'Long', price: 250, quantity: 100 },
    ]);
    expect(trades).toHaveLength(1);
    expect(equity.at(-1)?.equity).toBe(-5000);
  });

  it('should not trade without capital or at a price of nothing', () => {
    const bars = createBars(flat(100), flat(100), flat(110));
    const broke = runBacktest(bars, follow({ 0: LONG }), { ...RULES, capital: 0 });
    expect(broke).toMatchObject({ maxDrawdown: 0, maxDrawdownPercent: 0, orders: [], trades: [] });
    const sunk = createBars(flat(10), flat(-5), flat(-5));
    expect(runBacktest(sunk, follow({ 0: LONG, 1: LONG }), RULES).orders).toEqual([]);
  });

  it('should do nothing without bars or decisions', () => {
    expect(runBacktest([], follow({}), RULES)).toMatchObject({
      equity: [],
      orders: [],
      trades: [],
    });
    const { equity, maxDrawdown } = runBacktest(createBars(flat(1), flat(2)), follow({}), RULES);
    expect(equity.map((point) => point.equity)).toEqual([10_000, 10_000]);
    expect(maxDrawdown).toBe(0);
  });
});

describe('lots', () => {
  const buy = (rules: Partial<AccountRules>): number[] =>
    runBacktest(createBars(flat(100), flat(100)), follow({ 0: LONG }), {
      ...RULES,
      ...rules,
    }).orders.map(({ quantity }) => quantity);

  it('should round an entry down to whole lots', () => {
    expect(buy({ size: { amount: 1_999, unit: 'cash' } })).toEqual([19.99]);
    expect(buy({ lotSize: 1, size: { amount: 1_999, unit: 'cash' } })).toEqual([19]);
    expect(buy({ lotSize: 10, size: { amount: 1_999, unit: 'cash' } })).toEqual([10]);
  });

  it('should not enter for less than one lot', () => {
    expect(buy({ lotSize: 1000 })).toEqual([]);
  });

  it('should still close a position that it cannot turn round', () => {
    const { orders, trades } = runBacktest(
      createBars(flat(100), flat(100), flat(300), flat(300)),
      follow({ 0: LONG, 1: SHORT }),
      { ...RULES, lotSize: 10, size: { amount: 10, unit: 'percent' } },
    );
    // The short is decided on for 10 units, and the money for it is worked out at that close.
    expect(orders.map(({ isEntry, quantity }) => [isEntry, quantity])).toEqual([
      [true, 10],
      [true, 20],
    ]);
    const small = runBacktest(
      createBars(flat(100), flat(200), flat(200), flat(200)),
      follow({ 0: LONG, 1: SHORT }),
      { ...RULES, lotSize: 10, size: { amount: 1_000, unit: 'cash' } },
    );
    expect(small.orders.map(({ isEntry, quantity }) => [isEntry, quantity])).toEqual([
      [true, 10],
      [false, 10],
    ]);
    expect(trades).toHaveLength(2);
    expect(small.trades).toHaveLength(1);
  });
});

describe('margin', () => {
  const percent = (initial: number, maintenance: number): AccountRules['margin'] => ({
    initial: { kind: 'percent', percent: initial },
    maintenance: { kind: 'percent', percent: maintenance },
  });
  const FIXED: AccountRules['margin'] = {
    initial: { amount: 1_000, kind: 'fixed' },
    maintenance: { amount: 750, kind: 'fixed' },
  };
  const units = (amount: number): AccountRules['size'] => ({ amount, unit: 'units' });
  const cash = (amount: number): AccountRules['size'] => ({ amount, unit: 'cash' });

  it('should refuse units there is no margin for, and cut an amount of money to what there is', () => {
    const buy = (margin: AccountRules['margin'], size: AccountRules['size'], feePercent = 0) =>
      runBacktest(createBars(flat(100), flat(100)), follow({ 0: LONG }), {
        ...RULES,
        feePercent,
        margin,
        size,
      }).orders.map(({ quantity }) => quantity);
    expect(buy(FIXED, units(10))).toEqual([10]);
    expect(buy(FIXED, units(11))).toEqual([]);
    expect(buy(FIXED, cash(5_000))).toEqual([10]);
    expect(buy(percent(50, 25), units(200))).toEqual([200]);
    expect(buy(percent(50, 25), units(201))).toEqual([]);
    expect(buy(percent(100, 75), cash(50_000))).toEqual([100]);
    // The fee on the entry has to come out of the account as well.
    expect(buy(percent(100, 75), units(100), 1)).toEqual([]);
    expect(buy(percent(100, 75), cash(50_000), 1)[0]).toBeCloseTo(10_000 / 101, 10);
    expect(buy(undefined, cash(50_000))).toEqual([500]);
  });

  it('should cut before it rounds', () => {
    const { orders } = runBacktest(createBars(flat(100), flat(100)), follow({ 0: LONG }), {
      ...RULES,
      capital: 9_999,
      lotSize: 1,
      margin: FIXED,
      size: cash(5_000),
    });
    expect(orders[0].quantity).toBe(9);
  });

  it.each([
    ['long', LONG, percent(20, 10), [100, 100, 50, 60]],
    ['short', SHORT, percent(20, 10), [100, 180, 100, 170]],
    ['long', LONG, FIXED, [100, 100, 50, 60]],
    ['short', SHORT, FIXED, [100, 180, 100, 170]],
  ] as const)(
    'should close a %s where the account falls to its margin, costs and all',
    (side, enter, margin, bar) => {
      const quantity = margin === FIXED ? 9 : 30;
      const { equity, marginCalls, trades } = runBacktest(
        createBars(flat(100), flat(100), [...bar]),
        follow({ 0: enter }),
        {
          ...RULES,
          feePercent: 0.1,
          margin,
          pointValue: 10,
          size: units(quantity),
          taxPercent: 0.3,
        },
      );
      const price = trades[0].exit?.price ?? 0;
      expect(trades[0]).toMatchObject({ exit: { bar: 2, note: '保證金不足強平' }, side });
      expect(marginCalls).toBe(1);
      // Ten dollars a point, and 10% of that to keep.
      const left = margin === FIXED ? 750 * quantity : price * quantity;
      expect(equity.at(-1)?.equity).toBeCloseTo(left, 6);
    },
  );

  it('should never call a purchase that is paid for in full', () => {
    const bars = createBars(flat(100), flat(100), [100, 100, 1, 1], [1, 1000, 1, 1000]);
    const all = { ...RULES, feePercent: 0.1, size: units(99) };
    for (const maintenance of [0, 75, 99.95, 100]) {
      const margin = percent(100, maintenance);
      const { marginCalls, trades } = runBacktest(bars, follow({ 0: LONG }), { ...all, margin });
      expect([marginCalls, trades[0].exit]).toEqual([0, null]);
    }
    // With money to spare as well, where the price it is worked out at would be above nothing.
    const small = { ...all, margin: percent(100, 100), size: units(10) };
    expect(runBacktest(bars, follow({ 0: LONG }), small)).toMatchObject({ marginCalls: 0 });
  });

  it('should give way to a stop that is met first, and come before one that is not', () => {
    const bars = createBars(flat(100), flat(100), [100, 100, 60, 60]);
    const run = (stop: number) =>
      runBacktest(
        bars,
        follow({ 0: LONG, 1: { stopLoss: { note: 'SL', price: stop } } }),
        // The account falls to 10% of the trade at (100 - 10,000 / 400) / 0.9, about 83.33.
        { ...RULES, margin: percent(25, 10), size: units(400) },
      );
    expect(run(90)).toMatchObject({
      marginCalls: 0,
      trades: [{ exit: { note: 'SL', price: 90 } }],
    });
    const called = run(80);
    expect(called.marginCalls).toBe(1);
    expect(called.trades[0].exit?.price).toBeCloseTo(75 / 0.9, 10);
  });

  it('should close at the open when the price jumps past the margin, slippage and all', () => {
    const { marginCalls, trades } = runBacktest(
      createBars(flat(100), flat(100), flat(80)),
      follow({ 0: LONG }),
      { ...RULES, getSlippage: () => 1, margin: percent(25, 10), size: units(390) },
    );
    expect(marginCalls).toBe(1);
    expect(trades[0].exit).toMatchObject({ note: '保證金不足強平', price: 79 });
  });

  it('should turn round on what closing leaves', () => {
    const run = (price: number) =>
      runBacktest(
        createBars(flat(1_000), flat(1_000), flat(price)),
        follow({ 0: LONG, 1: SHORT }),
        { ...RULES, lotSize: 1, margin: FIXED, size: { amount: 60, unit: 'percent' } },
      );
    // 6 units long. At 700 they leave 8,200, enough for the 6 short; at 0.5 they leave 4,003.
    expect(run(700).trades.map(({ quantity }) => quantity)).toEqual([6, 6]);
    expect(run(0.5).trades.map(({ quantity }) => quantity)).toEqual([6, 4]);
    expect(run(0.5).orders[1].quantity).toBe(10);
  });

  it('should count no calls without margin', () => {
    const { marginCalls } = runBacktest(createBars(flat(1)), follow({}), RULES);
    expect(marginCalls).toBe(0);
  });

  it('should count the entries that come to nothing for want of a lot or of margin', () => {
    const bars = createBars(flat(100), flat(100), flat(100), flat(100));
    const count = (rules: Partial<AccountRules>, enter = { 0: LONG, 1: LONG }) =>
      runBacktest(bars, follow(enter), { ...RULES, ...rules }).skippedEntries;
    // 50 shares at 100: less than a lot of 1,000, each time it asks.
    expect(count({ lotSize: 1_000, size: cash(5_000) })).toBe(2);
    expect(count({ margin: FIXED, size: units(11) })).toBe(2);
    // One on the side that is held already is no entry.
    expect(count({ lotSize: 1, margin: FIXED, size: units(10) })).toBe(0);
    // Neither is one for nothing, or by an account with nothing in it.
    expect(count({ lotSize: 1, size: units(0) })).toBe(0);
    expect(count({ capital: 0, lotSize: 1, size: units(1) })).toBe(0);
    expect(count({ size: cash(0.5) })).toBe(0);
  });

  it('should count one that only closed the trade it was to turn round', () => {
    const { orders, skippedEntries, trades } = runBacktest(
      createBars(flat(1_000), flat(1_000), flat(300)),
      follow({ 0: LONG, 1: SHORT }),
      { ...RULES, margin: FIXED, size: units(10) },
    );
    expect(skippedEntries).toBe(1);
    expect(trades).toHaveLength(1);
    expect(orders[1]).toMatchObject({ isBuy: false, isEntry: false, quantity: 10 });
  });
});

describe('summarizeTrades', () => {
  const bars = createBars(
    flat(100),
    flat(100),
    flat(110),
    flat(110),
    flat(105),
    flat(105),
    flat(120),
  );
  const { trades } = runBacktest(
    bars,
    follow({
      0: LONG,
      1: { exit: { note: 'Out', side: 'long' } },
      2: LONG,
      3: { exit: { note: 'Out', side: 'long' } },
      4: LONG,
    }),
    RULES,
  );

  it('should count only what was closed', () => {
    expect(trades).toHaveLength(3);
    expect(summarizeTrades(trades)).toMatchObject({
      averageBars: 1,
      averageProfit: 25,
      count: 2,
      grossLoss: 50,
      grossProfit: 100,
      largestLoss: -50,
      largestWin: 100,
      losses: 1,
      netProfit: 50,
      profitFactor: 2,
      winRate: 50,
      wins: 1,
    });
  });

  it('should have no factor without a loss', () => {
    expect(summarizeTrades(trades.slice(0, 1))).toMatchObject({
      averageLoss: null,
      profitFactor: null,
    });
  });

  it('should have no rates without trades', () => {
    expect(summarizeTrades([])).toMatchObject({
      count: 0,
      grossLoss: 0,
      netProfit: 0,
      winRate: null,
    });
  });
});

describe('summarizeAccount', () => {
  it('should follow the published formulas', () => {
    const equity = [
      { equity: 100, time: Date.UTC(2026, 0, 1) },
      { equity: 110, time: Date.UTC(2026, 0, 31) },
      { equity: 99, time: Date.UTC(2026, 1, 28) },
    ];
    const entry = { bar: 0, note: '', price: 52, time: equity[0].time };
    const trade = {
      costs: 0,
      drawdown: 0,
      entry,
      exit: null,
      profit: -1,
      profitPercent: -1,
      quantity: 1,
      runUp: 0,
      side: 'long' as const,
    };
    const summary = summarizeAccount(
      { equity, maxDrawdown: 0, maxDrawdownPercent: 0, orders: [], trades: [trade] },
      { capital: 100, firstOpen: 50, lastClose: 55 },
    );
    // January +10%, February -10%: a mean of 0, a deviation of 10%.
    const riskFree = 0.02 / 12;
    expect(summary.sharpe).toBeCloseTo(-riskFree / 0.1, 10);
    expect(summary.sortino).toBeCloseTo(-riskFree / Math.sqrt((0.1 + riskFree) ** 2 / 2), 10);
    expect(summary.buyAndHold).toBeCloseTo(10, 10);
    expect(summary.openProfit).toBe(-1);
    // Nothing is closed yet.
    expect(summary).toMatchObject({ annualReturn: 0, totalReturn: 0 });
  });

  it('should take the returns of the closed trades over the whole period', () => {
    const year = 365.25 * DAY;
    const trade = {
      costs: 0,
      drawdown: 0,
      entry: { bar: 1, note: '', price: 80, time: year },
      exit: { bar: 2, note: '', price: 90, time: 2 * year },
      profit: 21,
      profitPercent: 21,
      quantity: 1,
      runUp: 0,
      side: 'long' as const,
    };
    const open = { ...trade, exit: null, profit: 50 };
    const equity = [100, 100, 171].map((worth, index) => ({ equity: worth, time: index * year }));
    const backtest = {
      equity,
      maxDrawdown: 0,
      maxDrawdownPercent: 0,
      orders: [],
      trades: [trade, open],
    };
    const prices = { firstOpen: 50, lastClose: 100 };
    const summary = summarizeAccount(backtest, { capital: 100, ...prices });
    expect(summary.annualReturn).toBeCloseTo(10, 10);
    expect(summary.totalReturn).toBeCloseTo(21, 10);
    expect(summary).toMatchObject({ buyAndHold: 100, openProfit: 50 });
    expect(summarizeAccount(backtest, { capital: 0, ...prices })).toMatchObject({
      annualReturn: null,
      totalReturn: null,
    });
  });

  it('should call an account that is used up a loss of all of it', () => {
    const backtest = runBacktest(
      createBars(flat(100), flat(100), flat(250), flat(250)),
      follow({ 0: SHORT }),
      { ...RULES, size: { amount: 100, unit: 'percent' } },
    );
    expect(
      summarizeAccount(backtest, { capital: 10_000, firstOpen: 100, lastClose: 250 }),
    ).toMatchObject({
      annualReturn: -100,
      openProfit: 0,
    });
  });

  it('should say nothing of an account that never traded', () => {
    const backtest = runBacktest(createBars(flat(1)), follow({}), RULES);
    expect(summarizeAccount(backtest, { capital: 10_000, firstOpen: 1, lastClose: 1 })).toEqual({
      annualReturn: null,
      buyAndHold: null,
      openProfit: 0,
      sharpe: null,
      sortino: null,
      totalReturn: 0,
    });
  });

  it('should have no ratios within one month', () => {
    const backtest = runBacktest(createBars(flat(1), flat(1), flat(2)), follow({ 0: LONG }), RULES);
    expect(
      summarizeAccount(backtest, { capital: 10_000, firstOpen: 1, lastClose: 2 }),
    ).toMatchObject({
      buyAndHold: 100,
      openProfit: 10,
      sharpe: null,
      sortino: null,
    });
  });
});
