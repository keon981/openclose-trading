import type { IndicatorConfig, IndicatorTableDrawing } from '@tradecanvas/chart';
import { describe, expect, it } from 'vite-plus/test';
import { BacktestStore } from '../../chart/backtest-store.ts';
import type { OrderMark } from '../../chart/order-marks.ts';
import { STRATEGIES } from '../../chart/strategies.ts';
import { createStrategy, describeProperties } from '../../chart/strategy-indicator.ts';
import { showStatus, type ShownStrategy } from '../../chart/strategy-status.ts';
import type { Decision, Order } from '../../market/backtest.ts';
import type { Bar } from '../../market/types.ts';
import { BTC_PERP_30M } from '../__mocks__/btc-perp-30m.ts';
import { CLOSED_CHART } from '../__mocks__/chart-context.ts';

const DECISIONS: Record<number, Decision> = {
  1: { enter: { note: 'up', side: 'long' } },
  3: { enter: { note: 'down', side: 'short' } },
  5: { exit: { note: 'out', side: 'short' } },
};

/** For 15% of the account each: 15 units from 10 to 14, then 13.25 short from 14 to 16. */
const STRATEGY = showStatus({
  id: 'test',
  inputs: describeProperties({ capital: '1,000', costs: '不計', feePercent: '0' }),
  name: 'Test',
  plan: () => ({ decide: (index) => DECISIONS[index] }),
  shortName: 'Test',
});
const BARS = [10, 10, 10, 12, 14, 12, 16].map((price, index): Bar => ({
  close: price,
  high: price + 1,
  low: price - 1,
  open: price,
  time: Date.UTC(2026, 0, 1) + index * 60_000,
  volume: 1,
}));

const show = (
  strategy: ShownStrategy,
  bars: Bar[],
  params: IndicatorConfig['params'] = {},
  background = '#131722',
): { marks: OrderMark[]; orders: Order[]; table?: IndicatorTableDrawing } => {
  const store = new BacktestStore();
  const { drawings, meta } = createStrategy(strategy, store, CLOSED_CHART).calculate(bars, {
    chartColors: { background, foreground: '#888888' },
    id: strategy.id,
    instanceId: 'one',
    interval: '30m',
    params,
    symbol: { currency: 'USDT', symbol: 'BTCUSDT', type: 'crypto' },
  });
  return {
    marks: (meta?.marks ?? []) as OrderMark[],
    orders: store.getSnapshot().get('one')?.backtest.orders ?? [],
    table: drawings?.at(-1) as IndicatorTableDrawing | undefined,
  };
};

const readRow = (table: IndicatorTableDrawing | undefined, row: number): (string | undefined)[] =>
  (table?.cells ?? []).filter((cell) => cell.row === row).map(({ text }) => text);

const TITLES = ['Netprofit', 'CloseTrade', 'Win', 'Factor', 'Drawdown'];

describe('the display every strategy shares', () => {
  it.each(STRATEGIES.map((strategy) => [strategy.name, strategy] as const))(
    'should be the one of %s',
    (_name, strategy) => {
      const { marks, orders, table } = show(strategy, BTC_PERP_30M);
      expect(readRow(table, 0)).toEqual(TITLES);
      expect(marks.map(({ bar, note }) => [bar, note])).toEqual(
        orders.map(({ bar, note }) => [bar, note]),
      );
      // Crypto has no institutions to follow.
      expect(orders.length > 0).toBe(strategy.id !== 'institution-strategy');

      const off = { isBuyShown: false, isSellShown: false, isTableShown: false };
      const hidden = show(strategy, BTC_PERP_30M, off);
      expect(hidden.marks).toEqual([]);
      expect(readRow(hidden.table, 0)).not.toEqual(TITLES);
      expect(hidden.orders).toEqual(orders);
    },
  );

  it('should show the buys and the sells apart', () => {
    const list = (params?: IndicatorConfig['params']): string[] =>
      show(STRATEGY, BARS, params).marks.map(({ note }) => note);
    expect(list()).toEqual(['up', 'down', 'out']);
    // Covering a short is a buy as well.
    expect(list({ isSellShown: false })).toEqual(['up', 'out']);
    expect(list({ isBuyShown: false })).toEqual(['down']);
  });

  it('should put a sign on the entries alone, at the high and low of their bars', () => {
    const { marks } = show(STRATEGY, BARS);
    expect(marks.map(({ bubble, high, low }) => [bubble?.text, high, low])).toEqual([
      ['🌙', 11, 9],
      ['👻', 15, 13],
      [undefined, 17, 15],
    ]);
  });

  it('should write out what the trades came to', () => {
    expect(readRow(show(STRATEGY, BARS).table, 1)).toEqual([
      '34.25\n3.43 %',
      '2\nW: 1 | L: 1',
      '50 %',
      '2.33',
      '25.75',
    ]);
    expect(readRow(show(STRATEGY, BARS.slice(0, 1)).table, 1)).toEqual([
      '0\n0 %',
      '0\nW: 0 | L: 0',
      '—',
      '—',
      '0',
    ]);
    expect(readRow(show(STRATEGY, BARS, { capital: '0' }).table, 1)[0]).toBe('0\n—');
  });

  it('should have only the columns asked for, side by side', () => {
    const { table } = show(STRATEGY, BARS, { isCountShown: false, isFactorShown: false });
    expect(readRow(table, 0)).toEqual(['Netprofit', 'Win', 'Drawdown']);
    expect(readRow(table, 1)).toEqual(['34.25\n3.43 %', '50 %', '25.75']);
    expect(table).toMatchObject({ columns: 3 });
    expect(table?.cells.map(({ column }) => column)).toEqual([0, 0, 1, 1, 2, 2]);
  });

  it('should draw no table when it is off or has no columns left', () => {
    expect(show(STRATEGY, BARS, { isTableShown: false }).table).toBeUndefined();
    const noColumns = {
      isCountShown: false,
      isDrawdownShown: false,
      isFactorShown: false,
      isNetProfitShown: false,
      isWinRateShown: false,
    };
    expect(show(STRATEGY, BARS, noColumns).table).toBeUndefined();
  });

  it("should keep the script's colours on a dark chart, and be read on a light one", () => {
    const readInks = (background: string): (string | undefined)[] =>
      (show(STRATEGY, BARS, {}, background).table?.cells ?? [])
        .filter(({ column }) => column === 0 || column === 4)
        .map(({ textColor }) => textColor);
    expect(readInks('#131722')).toEqual(['#ffffff', '#ffffff', '#ffffff', '#ff5252']);
    const [title, profit, , drawdown] = readInks('#ffffff');
    expect([title, profit]).toEqual(['#363a45', '#363a45']);
    expect(drawdown).toMatch(/^rgb\(/);
  });

  it('should place and paint the table as set', () => {
    expect(show(STRATEGY, BARS).table).toMatchObject({ position: 'bottom-center' });
    const { table } = show(STRATEGY, BARS, {
      tableColor: '#ff0000',
      tablePosition: '右上',
      tableSize: '小',
    });
    expect(table).toMatchObject({ position: 'top-right' });
    expect(table?.cells[0]).toMatchObject({ size: 11, text: 'Netprofit' });
    expect(table?.cells[0].color).toMatch(/^rgba\(255, 0, 0, /);
  });
});
