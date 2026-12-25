import type { IndicatorConfig, IndicatorOutput, IndicatorTableDrawing } from '@tradecanvas/chart';
import { describe, expect, it } from 'vite-plus/test';
import { BacktestStore, type StrategyResult } from '../../chart/backtest-store.ts';
import type { ChartContext } from '../../chart/chart-context.ts';
import { createSnrIndicator } from '../../chart/snr-indicator.ts';
import { SNR_STRATEGY } from '../../chart/snr-strategy.ts';
import type { OrderMark } from '../../chart/order-marks.ts';
import { createStrategy } from '../../chart/strategy-indicator.ts';
import type { Bar } from '../../market/types.ts';
import { BTC_PERP_30M } from '../__mocks__/btc-perp-30m.ts';
import { CLOSED_CHART } from '../__mocks__/chart-context.ts';

const makeConfig = (params: IndicatorConfig['params'] = {}): IndicatorConfig => ({
  chartColors: { background: '#131722', foreground: '#d1d4dc' },
  id: 'snr-strategy',
  instanceId: 'one',
  interval: '30m',
  params,
  symbol: { currency: 'USDT', minTick: 0.1, pricePrecision: 1, symbol: 'BTCUSDT', type: 'crypto' },
});

const run = (
  params?: IndicatorConfig['params'],
  bars: Bar[] = BTC_PERP_30M,
  context: ChartContext = CLOSED_CHART,
): { orders: [number, string][]; output: IndicatorOutput; result?: StrategyResult } => {
  const store = new BacktestStore();
  const output = createStrategy(SNR_STRATEGY, store, context).calculate(bars, makeConfig(params));
  const result = store.getSnapshot().get('one');
  const orders = (result?.backtest.orders ?? []).map(({ bar, note }): [number, string] => [
    bar,
    note,
  ]);
  return { orders, output, result };
};

/** The bars it marks as broken out or down. */
const findMarks = ({ series = [] }: IndicatorOutput): [number, string][] =>
  series.flatMap((point, bar): [number, string][] => [
    ...(point?.breakUpMark ? [[bar, '突破'] as [number, string]] : []),
    ...(point?.breakDownMark ? [[bar, '跌破'] as [number, string]] : []),
  ]);

describe('the strategy version of the SNR indicator', () => {
  it('should buy the bar after a breakout and sell the bar after a breakdown', () => {
    const { orders, output } = run();
    expect(findMarks(output)).toEqual([
      [121, '跌破'],
      [140, '突破'],
      [213, '跌破'],
      [237, '突破'],
    ]);
    expect(orders).toEqual([
      [141, '做多'],
      [214, '出場'],
      [238, '做多'],
    ]);
  });

  it('should turn round at each when it trades both ways', () => {
    expect(run({ direction: '多空都做' }).orders).toEqual([
      [122, '做空'],
      [141, '做多'],
      [214, '做空'],
      [238, '做多'],
    ]);
  });

  it('should go by the settings of the indicator, which are its own', () => {
    const { orders, output } = run({ breakoutSnr: 0.3, majorLength: 4, minorLength: 2 });
    expect(findMarks(output)).toHaveLength(11);
    expect(orders).toEqual([
      [141, '做多'],
      [187, '出場'],
      [219, '做多'],
      [289, '出場'],
    ]);
  });

  it('should show all that the indicator shows, and its results besides', () => {
    const params = { isEmaShown: true, majorLength: 8 };
    const indicator = createSnrIndicator(CLOSED_CHART);
    const alone = indicator.calculate(BTC_PERP_30M, makeConfig(params));
    const { output } = run(params);
    expect(output.palette).toEqual(alone.palette);
    expect(output.series).toMatchObject(alone.series ?? []);
    expect(output.drawings?.slice(0, -1)).toEqual(alone.drawings);
    const table = output.drawings?.at(-1) as IndicatorTableDrawing;
    expect(table.cells[0].text).toBe('Netprofit');

    const { descriptor } = createStrategy(SNR_STRATEGY, new BacktestStore(), CLOSED_CHART);
    const { alertConditions = [], defaultConfig, inputs, plots } = indicator.descriptor;
    expect(descriptor.defaultConfig).toMatchObject(defaultConfig);
    expect(descriptor.inputs).toMatchObject(inputs ?? {});
    expect(descriptor.plots).toEqual(plots);
    expect(descriptor.alertConditions?.slice(0, alertConditions.length)).toEqual(alertConditions);
  });

  it('should draw an order past the words of the signal before it', () => {
    const findWritten = (params?: IndicatorConfig['params']): unknown[] =>
      ((run(params).output.meta?.marks ?? []) as OrderMark[]).map(({ written }) => written);
    // The bar the first is bought on turns another zone to support, which is written below it too.
    expect(findWritten()).toEqual(
      [[140, 141], [213], [237]].map((written) => written.map((bar) => BTC_PERP_30M[bar])),
    );
    expect(findWritten({ isZen: true })).toEqual([[], [], []]);
  });

  it('should show no signal of a bar that is still forming, as the indicator does', () => {
    const bars = BTC_PERP_30M.slice(0, 141);
    expect(findMarks(run({}, bars).output)).toContainEqual([140, '突破']);
    const forming = run({}, bars, { ...CLOSED_CHART, isLastBarClosed: () => false });
    expect(findMarks(forming.output)).toEqual([[121, '跌破']]);
    expect(forming.orders).toEqual([]);
  });

  it('should trade nothing where nothing breaks, or on bars the chart made up', () => {
    const flat = BTC_PERP_30M.map(({ time }) => ({
      close: 5,
      high: 5,
      low: 5,
      open: 5,
      time,
      volume: 1,
    }));
    expect(run({}, flat).orders).toEqual([]);
    const renko = run({}, BTC_PERP_30M, { ...CLOSED_CHART, hasMadeUpBars: () => true });
    expect(renko.orders).toEqual([]);
    expect(renko.output.drawings).toHaveLength(2);
  });
});
