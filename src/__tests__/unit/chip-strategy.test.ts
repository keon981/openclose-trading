import type { IndicatorConfig } from '@tradecanvas/chart';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { BacktestStore, type StrategyResult } from '../../chart/backtest-store.ts';
import { chipLoader } from '../../chart/chip-indicators.ts';
import { CHIP_STRATEGY } from '../../chart/chip-strategy.ts';
import { createStrategy } from '../../chart/strategy-indicator.ts';
import type { ChipDay } from '../../market/chips.ts';
import type { Bar } from '../../market/types.ts';
import { CLOSED_CHART } from '../__mocks__/chart-context.ts';

const { fetch } = vi.hoisted(() => ({ fetch: vi.fn<() => Promise<unknown>>() }));
vi.mock('void/client', () => ({ fetch }));

const DAY = 24 * 60 * 60_000;
const HOUR = 60 * 60_000;
/** A Monday. */
const START = Date.UTC(2026, 10, 2);

/** One day after another, weekends left out, with what foreign investors bought net. */
const makeDays = (nets: number[]): ChipDay[] =>
  nets.map((foreign, index) => ({
    date: new Date(START + (index + 2 * Math.floor(index / 5)) * DAY).toISOString().slice(0, 10),
    dealer: 0,
    foreign,
    margin: null,
    short: null,
    trust: -foreign,
  }));

const makeBar = (time: number): Bar => ({
  close: 10,
  high: 10,
  low: 10,
  open: 10,
  time,
  volume: 1,
});

const makeDailyBars = (days: ChipDay[]): Bar[] => days.map(({ date }) => makeBar(Date.parse(date)));

/** The five bars of a trading day. */
const makeHours = ({ date }: ChipDay): Bar[] => {
  const open = Date.parse(`${date}T09:00:00+08:00`);
  return [0, 1, 2, 3, 4].map((hour) => makeBar(open + hour * HOUR));
};

const makeConfig = (
  symbol: string,
  { interval = '1d', params = {} }: Partial<IndicatorConfig> = {},
): IndicatorConfig => ({
  exchangeTimeZone: 'Asia/Taipei',
  id: CHIP_STRATEGY.id,
  instanceId: 'one',
  interval,
  params,
  symbol: { currency: 'TWD', symbol, type: 'stock' },
});

/** Calculates it as a chart does: once, and again when told that the days are in. */
const run = async (
  config: IndicatorConfig,
  bars: Bar[],
  days: ChipDay[],
): Promise<StrategyResult | undefined> => {
  fetch.mockResolvedValueOnce({ data: { isLimited: false, rows: days }, ok: true });
  const store = new BacktestStore();
  const strategy = createStrategy(CHIP_STRATEGY, store, CLOSED_CHART);
  const recompute = vi.fn<(asked: IndicatorConfig) => void>();
  const disconnect = strategy.connect?.({ alert: () => {}, recompute });
  expect(strategy.calculate(bars, config).pending).toBe(true);
  expect(store.getSnapshot().size).toBe(0);
  await vi.waitFor(() => expect(recompute).toHaveBeenCalledWith(config));
  strategy.calculate(bars, config);
  disconnect?.();
  return store.getSnapshot().get('one');
};

const describeOrders = (result: StrategyResult | undefined): [number, string][] =>
  (result?.backtest.orders ?? []).map(({ bar, note }) => [bar, note]);

afterEach(() => fetch.mockReset());

describe('the strategy of the institutions', () => {
  const nets = [1, 2, -1, 3, 4, 5, 6, -1, -2, 7, -3, -4, -5, 8];

  it('should buy the day after the third day of buying and turn after the third of selling', async () => {
    const days = makeDays(nets);
    const result = await run(makeConfig('A'), makeDailyBars(days), days);
    expect(describeOrders(result)).toEqual([
      [6, '做多'],
      [13, '做空'],
    ]);
    expect(result?.note).toBe('外資買賣超從 2026/11/02 起');
  });

  it('should follow whom and as long as it is told', async () => {
    const days = makeDays(nets);
    const params = { buyDays: 2, investor: '投信', sellDays: 4 };
    const result = await run(makeConfig('B', { params }), makeDailyBars(days), days);
    expect(describeOrders(result)).toEqual([
      [7, '做空'],
      [9, '做多'],
    ]);
  });

  it("should not know a day's figures before its last bar has closed", async () => {
    const days = makeDays([1, 2, 3, 4, 5]);
    const bars = days.flatMap(makeHours);
    const result = await run(makeConfig('C', { interval: '1h' }), bars, days);
    // The third day's last bar is number 14, and the fourth day opens on 15.
    expect(describeOrders(result)).toEqual([[15, '做多']]);
  });

  it('should not miss the figures of a day the chart has no bars for', async () => {
    const days = makeDays([-1, 1, 2, 3, 4, 5]);
    const withoutThird = days.toSpliced(3, 1);
    const daily = await run(makeConfig('G'), makeDailyBars(withoutThird), days);
    expect(describeOrders(daily)).toEqual([[3, '做多']]);
    const hourly = await run(
      makeConfig('H', { interval: '1h' }),
      withoutThird.flatMap(makeHours),
      days,
    );
    expect(describeOrders(hourly)).toEqual([[15, '做多']]);
  });

  it('should leave alone a streak that got long enough before the chart begins', async () => {
    const days = makeDays([1, 2, 3, 4, 5, -1, -2, -3, -4]);
    const result = await run(makeConfig('I'), makeDailyBars(days).slice(3), days);
    expect(describeOrders(result)).toEqual([[5, '做空']]);
  });

  it('should see a streak that got long enough within a week and still goes on', async () => {
    const days = makeDays([-1, 1, 2, 3, 4, 5, -1, 1, 2, -1, 1, 1, 1, 1, -1, 1]);
    const weeks = [0, 7, 14, 21].map((day) => makeBar(START + day * DAY));
    const result = await run(makeConfig('D', { interval: '1w' }), weeks, days);
    expect(describeOrders(result)).toEqual([[1, '做多']]);
  });

  it('should begin where the reports of the institutions do', async () => {
    const days = makeDays(nets);
    const before = days.map((day, index) =>
      index < 3 ? { ...day, dealer: null, foreign: null, margin: 5, trust: null } : day,
    );
    const result = await run(makeConfig('J'), makeDailyBars(days), before);
    expect(result?.note).toBe('外資買賣超從 2026/11/05 起');
    expect(describeOrders(result)).toEqual([
      [6, '做多'],
      [13, '做空'],
    ]);
  });

  it('should let go of its days and its results when it is taken off the chart', async () => {
    const config = makeConfig('K');
    const store = new BacktestStore();
    const strategy = createStrategy(CHIP_STRATEGY, store, CLOSED_CHART);
    const recompute = vi.fn<(asked: IndicatorConfig) => void>();
    const disconnect = strategy.connect?.({ recompute });
    fetch.mockResolvedValue({ data: { isLimited: false, rows: makeDays(nets) }, ok: true });
    strategy.calculate(makeDailyBars(makeDays(nets)), config);
    await vi.waitFor(() => expect(recompute).toHaveBeenCalledTimes(1));
    strategy.calculate(makeDailyBars(makeDays(nets)), config);
    expect(store.getSnapshot().size).toBe(1);

    strategy.release?.(config);
    chipLoader.reload('K');
    expect(store.getSnapshot().size).toBe(0);
    expect(fetch).toHaveBeenCalledTimes(1);
    disconnect?.();
  });

  it('should trade nothing where there are no figures', async () => {
    const empty = await run(makeConfig('E'), makeDailyBars(makeDays(nets)), []);
    expect(empty).toMatchObject({ backtest: { orders: [] }, note: '還沒有籌碼資料' });

    const store = new BacktestStore();
    const { drawings } = createStrategy(CHIP_STRATEGY, store, CLOSED_CHART).calculate(
      makeDailyBars(makeDays(nets)),
      { ...makeConfig('F'), symbol: { currency: 'USD', symbol: 'AAPL', type: 'stock' } },
    );
    expect(drawings?.[0]).toMatchObject({ cells: [{ text: '只有台股上市櫃有價證券有籌碼資料' }] });
    expect(store.getSnapshot().get('one')).toMatchObject({
      backtest: { orders: [] },
      note: '只有台股上市櫃有價證券有籌碼資料',
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
