import type { IndicatorConfig, IndicatorOutput } from '@tradecanvas/chart';
import { describe, expect, it } from 'vite-plus/test';
import { maIndicator } from '../../chart/ma-indicator.ts';
import type { Bar } from '../../market/types.ts';

const DARK = '#131722';
const LIGHT = '#ffffff';

const makeBars = (closes: number[]): Bar[] =>
  closes.map((close, index) => ({
    close,
    high: close + 2,
    low: close - 1,
    open: close,
    time: index * 60_000,
    volume: index + 1,
  }));

const calculate = (
  bars: Bar[],
  params: IndicatorConfig['params'] = {},
  background = DARK,
): Required<Pick<IndicatorOutput, 'palette' | 'series'>> => {
  const { palette = [], series = [] } = maIndicator.calculate(bars, {
    chartColors: { background, foreground: '#787b86' },
    id: 'ma',
    instanceId: 'ma_1',
    params,
  });
  return { palette, series };
};

const only = (type: string, length: number, source = '收盤價'): IndicatorConfig['params'] => ({
  MA1Length: length,
  MA1Source: source,
  MA1Type: type,
});

const RISING = makeBars(Array.from({ length: 300 }, (_, index) => 100 + index));

describe('moving averages', () => {
  it('should start with eight EMA lines of the close', () => {
    const { defaultConfig } = maIndicator.descriptor;
    const pick = (part: string): unknown[] =>
      [1, 2, 3, 4, 5, 6, 7, 8].map((number) => defaultConfig[`MA${number}${part}`]);

    expect(Object.keys(calculate(RISING).series.at(-1) ?? {})).toEqual(
      [1, 2, 3, 4, 5, 6, 7, 8].map((number) => `MA${number}`),
    );
    expect(pick('Length')).toEqual([8, 13, 21, 34, 55, 89, 144, 233]);
    expect(new Set(pick('Type'))).toEqual(new Set(['EMA']));
    expect(new Set(pick('Source'))).toEqual(new Set(['收盤價']));
  });

  it('should average by the type, source and length picked', () => {
    const bars = makeBars([1, 2, 6, 4]);
    const last = (params: IndicatorConfig['params']): number | undefined =>
      calculate(bars, params).series.at(-1)?.MA1;

    expect(last(only('SMA', 3))).toBeCloseTo(4, 10);
    // From the mean of the first three, half of the way to the fourth.
    expect(last(only('EMA', 3))).toBeCloseTo(3.5, 10);
    expect(last(only('SMMA (RMA)', 3))).toBeCloseTo(3 + 1 / 3, 10);
    expect(last(only('WMA', 3))).toBeCloseTo((2 + 6 * 2 + 4 * 3) / 6, 10);
    expect(last(only('VWMA', 3))).toBeCloseTo((2 * 2 + 6 * 3 + 4 * 4) / 9, 10);
    expect(last(only('SMA', 3, '最高價'))).toBeCloseTo(6, 10);
    expect(last(only('SMA', 3, 'HL2'))).toBeCloseTo(4.5, 10);
  });

  it('should have a line for every type and source on offer', () => {
    const { inputs } = maIndicator.descriptor;
    const list = (name: string): string[] => (inputs?.[name].options ?? []).map(String);

    for (const type of list('MA1Type')) {
      for (const source of list('MA1Source')) {
        const point = calculate(RISING, only(type, 20, source)).series.at(-1);
        expect(point?.MA1, `${type} of ${source}`).toBeGreaterThan(370);
      }
    }
  });

  it('should add and drop lines as they are switched', () => {
    const { series } = calculate(RISING, { MA10: true, MA10Length: 5, MA2: false });
    expect(Object.keys(series.at(-1) ?? {})).toEqual([
      'MA1',
      'MA3',
      'MA4',
      'MA5',
      'MA6',
      'MA7',
      'MA8',
      'MA10',
    ]);
  });

  it('should give each line its own colour, in fields a point does not list', () => {
    const { palette, series } = calculate(RISING, { MA3Color: '#123456' });
    const point = series.at(-1);
    const getColor = (key: string): string | undefined => {
      const { paletteBy = '' } =
        maIndicator.descriptor.plots?.find((plot) => plot.key === key) ?? {};
      return palette[point?.[paletteBy] ?? -1];
    };
    expect(getColor('MA1')).toBe('#ffffff');
    expect(getColor('MA3')).toBe('#123456');
    expect(getColor('MA8')).toBe('#808000');
    expect(Object.keys(point ?? {}).filter((key) => key.endsWith('Tone'))).toEqual([]);
  });

  it('should darken only the pale defaults on a light chart', () => {
    const { palette } = calculate(RISING, { MA3Color: '#123456' }, LIGHT);
    expect(palette.slice(0, 4)).toEqual(['#131722', '#f9a825', '#123456', '#9c27b0']);
  });

  it('should draw nothing until there are enough bars', () => {
    const { series } = calculate(makeBars([1, 2, 3, 4, 5, 6, 7, 8]));
    expect(Object.keys(series[6] ?? {})).toEqual([]);
    expect(Object.keys(series[7] ?? {})).toEqual(['MA1']);
    expect(calculate([]).series).toEqual([]);
  });
});
