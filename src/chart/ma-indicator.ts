import {
  IndicatorBase,
  IndicatorValueMap,
  ta,
  type BuiltInIndicatorId,
  type DataSeries,
  type DefinedIndicatorInput,
  type IndicatorConfig,
  type IndicatorDescriptor,
  type IndicatorOutput,
  type IndicatorPlugin,
  type IndicatorValue,
  type PriceSource,
} from '@tradecanvas/chart';
import { isDark } from './snr-colors.ts';

/** What the viewer picks, and the chart's own indicator or price behind it. */
const TYPES = {
  SMA: 'sma',
  EMA: 'ema',
  'SMMA (RMA)': 'smma',
  WMA: 'wma',
  VWMA: 'vwma',
  HMA: 'hma',
  DEMA: 'dema',
  TEMA: 'tema',
} satisfies Record<string, BuiltInIndicatorId>;
const SOURCES = {
  收盤價: 'close',
  開盤價: 'open',
  最高價: 'high',
  最低價: 'low',
  HL2: 'hl2',
  HLC3: 'hlc3',
  OHLC4: 'ohlc4',
  HLCC4: 'hlcc4',
} satisfies Record<string, PriceSource>;

/** The first eight are on from the start. */
const LINES = [
  { color: '#ffffff', length: 8 },
  { color: '#ffeb3b', length: 13 },
  { color: '#00bcd4', length: 21 },
  { color: '#9c27b0', length: 34 },
  { color: '#00897b', length: 55 },
  { color: '#880e4f', length: 89 },
  { color: '#ff9800', length: 144 },
  { color: '#808000', length: 233 },
  { color: '#2962ff', length: 377 },
  { color: '#4caf50', length: 610 },
  { color: '#e91e63', length: 987 },
  { color: '#787b86', length: 1597 },
].map((line, index) => ({ ...line, index, name: `MA${index + 1}` }));

/** What the colours too pale for a light chart become there. */
const LIGHT_COLORS: Record<string, string> = {
  '#ffeb3b': '#f9a825',
  '#ffffff': '#131722',
};

/** The settings dialog lists them in this order; `app.css` lays out each line's five as a row. */
const INPUTS: Record<string, DefinedIndicatorInput> = Object.fromEntries(
  LINES.flatMap(({ color, index, length, name }): [string, DefinedIndicatorInput][] => [
    [name, { default: index < 8, label: name }],
    // Options without labels: the legend would write out each labelled one that is not the default.
    [`${name}Type`, { default: 'EMA', label: `${name} 類型`, options: Object.keys(TYPES) }],
    [`${name}Source`, { default: '收盤價', label: `${name} 來源`, options: Object.keys(SOURCES) }],
    [`${name}Length`, { default: length, kind: 'int', label: `${name} 長度`, min: 1 }],
    [`${name}Color`, { default: color, kind: 'color', label: `${name} 顏色` }],
  ]),
);

const DEFAULTS = Object.fromEntries(
  Object.entries(INPUTS).map(([name, input]) => [name, input.default]),
) as IndicatorConfig['params'];

/**
 * Where each line finds its colour in the palette. Every point inherits them unlisted, as the
 * chart offers an alert on each number a point lists.
 */
const PALETTE_INDEXES = Object.defineProperties(
  {},
  Object.fromEntries(LINES.map(({ index, name }) => [`${name}Tone`, { value: index }])),
);

class MaIndicator extends IndicatorBase {
  override descriptor: IndicatorDescriptor = {
    category: 'movingAverages',
    defaultConfig: DEFAULTS,
    id: 'ma',
    inputs: INPUTS,
    name: '均線（多條）',
    placement: 'overlay',
    plots: LINES.map(({ index, name }) => ({
      color: index,
      key: name,
      paletteBy: `${name}Tone`,
      title: name,
    })),
    readsChartColors: true,
    shortName: '均線',
  };

  override calculate(bars: DataSeries, { chartColors, params }: IndicatorConfig): IndicatorOutput {
    const inputs = { ...DEFAULTS, ...params };
    const columns = {
      close: bars.map(({ close }) => close),
      high: bars.map(({ high }) => high),
      low: bars.map(({ low }) => low),
      open: bars.map(({ open }) => open),
      volume: bars.map(({ volume }) => volume),
    };
    const averages = LINES.filter(({ name }) => inputs[name]).map(({ name }) => ({
      line: ta.indicator(TYPES[inputs[`${name}Type`] as keyof typeof TYPES], columns, {
        period: Number(inputs[`${name}Length`]),
        source: SOURCES[inputs[`${name}Source`] as keyof typeof SOURCES],
      }).value,
      name,
    }));

    const values = new IndicatorValueMap();
    const series = bars.map(({ time }, index) => {
      const point: IndicatorValue = Object.create(PALETTE_INDEXES);
      for (const { line, name } of averages) {
        if (line[index] !== undefined) {
          point[name] = line[index];
        }
      }
      values.set(time, point);
      return point;
    });

    const isGroundDark = isDark(chartColors?.background ?? '#ffffff');
    const palette = LINES.map(({ name }) => {
      const color = String(inputs[`${name}Color`]);
      return isGroundDark ? color : (LIGHT_COLORS[color] ?? color);
    });
    return { palette, series, values };
  }
}

export const maIndicator: IndicatorPlugin = new MaIndicator();
