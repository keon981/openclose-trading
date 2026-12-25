import { ta, type BuiltInIndicatorId, type DataSeries, type PriceSource } from '@tradecanvas/chart';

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

export type Columns = Record<'close' | 'high' | 'low' | 'open' | 'volume', number[]>;

export const AVERAGE_TYPES = Object.keys(TYPES);
export const AVERAGE_SOURCES = Object.keys(SOURCES);

export const getColumns = (bars: DataSeries): Columns => ({
  close: bars.map(({ close }) => close),
  high: bars.map(({ high }) => high),
  low: bars.map(({ low }) => low),
  open: bars.map(({ open }) => open),
  volume: bars.map(({ volume }) => volume),
});

/** A moving average of a type and a source as the viewer picked them. */
export const calculateAverage = (
  columns: Columns,
  { length, source, type }: { length: number; source: string; type: string },
): (number | undefined)[] =>
  ta.indicator(TYPES[type as keyof typeof TYPES], columns, {
    period: length,
    source: SOURCES[source as keyof typeof SOURCES],
  }).value;
