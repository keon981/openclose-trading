import type { IndicatorConfig, IndicatorOutput } from '@tradecanvas/chart';
import { describe, expect, it } from 'vite-plus/test';
import { createSnrIndicator } from '../../chart/snr-indicator.ts';
import type { Bar } from '../../market/types.ts';
import { BTC_PERP_30M } from '../__mocks__/btc-perp-30m.ts';

const CONFIG: IndicatorConfig = {
  chartColors: { background: '#131722', foreground: '#d1d4dc' },
  id: 'snr-zones',
  instanceId: 'snr-zones_1',
  interval: '30m',
  params: {},
  symbol: { minTick: 0.1, pricePrecision: 1, symbol: 'BTCUSDT' },
};

interface Options {
  hasMadeUpBars?: boolean;
  isLastBarClosed?: boolean;
  params?: IndicatorConfig['params'];
}

type Drawn = Required<Pick<IndicatorOutput, 'drawings' | 'series'>>;

const calculate = (
  bars: Bar[],
  { hasMadeUpBars = false, isLastBarClosed = false, params = {} }: Options = {},
): Drawn => {
  const indicator = createSnrIndicator({
    hasMadeUpBars: () => hasMadeUpBars,
    isLastBarClosed: () => isLastBarClosed,
  });
  const { drawings = [], series = [] } = indicator.calculate(bars, { ...CONFIG, params });
  return { drawings, series };
};

const getTexts = ({ drawings }: Drawn): string[] =>
  drawings.flatMap((drawing) =>
    drawing.kind === 'table' ? drawing.cells.map(({ text = '' }) => text) : [],
  );

/** A bar that breaks out of a resistance, on its close. */
const findBreakout = (): number =>
  calculate(BTC_PERP_30M, { isLastBarClosed: true }).series.findIndex(
    (point) => point?.breakUp === 1,
  );

describe('SNR indicator', () => {
  it("should write the author's published panel", () => {
    const texts = getTexts(calculate(BTC_PERP_30M)).join(' | ');
    expect(texts).toContain('◈ 46556.4');
    expect(texts).toContain('◈ 46067.7');
    expect(texts).toContain('0.23 雜訊 | TNR 0.23 ▼');
    expect(texts).toContain('◈ 2 區共振 · 46112.6–46649.9');
    expect(texts).toContain('SNR 0.88 (多段)');
  });

  it('should tell a signal on the bar after it, once the bar is closed', () => {
    const at = findBreakout();
    expect(at).toBeGreaterThan(0);

    const forming = calculate(BTC_PERP_30M.slice(0, at + 1)).series.at(-1);
    expect(forming?.breakUp).toBe(0);

    const next = calculate(BTC_PERP_30M.slice(0, at + 2)).series.at(-1);
    expect(next?.breakUp).toBe(1);
    expect(next).not.toHaveProperty('breakUpMark');
  });

  it('should tell a signal on its own bar when the market has closed', () => {
    const at = findBreakout();
    const bars = BTC_PERP_30M.slice(0, at + 1);
    const closed = calculate(bars, { isLastBarClosed: true }).series.at(-1);
    expect(closed).toMatchObject({ breakUp: 1, breakUpMark: bars[at].low });
  });

  it('should offer nothing but its alerts to watch on a bar without marks', () => {
    const point = calculate(BTC_PERP_30M).series[0];
    expect(Object.keys(point ?? {}).sort()).toEqual([
      'breakDown',
      'breakUp',
      'confluentBreakDown',
      'confluentBreakUp',
      'confluentHold',
      'confluentReject',
      'flipToResistance',
      'flipToSupport',
    ]);
  });

  it('should stop on bars the chart made up', () => {
    const output = calculate(BTC_PERP_30M, { hasMadeUpBars: true });
    expect(output.series.every((point) => point === null)).toBe(true);
    expect(getTexts(output)).toContain('⚠️ 已暫停');
    expect(output.drawings).toHaveLength(1);
  });

  it('should draw neither words nor marks in zen mode', () => {
    const { drawings, series } = calculate(BTC_PERP_30M, { params: { isZen: true } });
    expect(drawings.some((drawing) => drawing.kind === 'table')).toBe(false);
    expect(drawings.some((drawing) => drawing.kind === 'box' && drawing.text)).toBe(false);
    expect(
      series.some((point) => Object.keys(point ?? {}).some((key) => key.endsWith('Mark'))),
    ).toBe(false);
  });

  it('should have nothing to draw without bars', () => {
    expect(calculate([])).toEqual({ drawings: [], series: [] });
  });
});
