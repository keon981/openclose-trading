/** `futures` are those of the US, `taifex` those of Taiwan. */
export type Market = 'crypto' | 'futures' | 'taifex' | 'tw' | 'us';

export type InstrumentType = 'crypto' | 'etf' | 'futures' | 'index' | 'stock';

export const TIMEFRAMES = ['1m', '5m', '15m', '30m', '1h', '1d', '1w', '1M'] as const;

export type Timeframe = (typeof TIMEFRAMES)[number];

export interface Instrument {
  currency: string;
  delayMinutes: number;
  exchange: string;
  id: string;
  market: Market;
  minTick: number;
  name: string;
  /** The ticker its data source knows it by: `2330.TW`, `BTCUSDT`. */
  sourceSymbol: string;
  timeZone: string;
  type: InstrumentType;
}

/** What a symbol search shows of an instrument. */
export type SymbolMatch = Pick<Instrument, 'exchange' | 'id' | 'name' | 'type'>;

/** One price bar. A daily or longer bar is stamped 00:00 UTC of the date it names. */
export interface Bar {
  close: number;
  high: number;
  low: number;
  open: number;
  time: number;
  volume: number;
}

export interface QuoteSnapshot {
  change: number;
  changePercent: number;
  high: number | null;
  id: string;
  /**
   * Whether the source says so and its last prices are in. This covers the holidays and half days
   * the trading hours do not.
   */
  isMarketClosed: boolean;
  last: number;
  low: number | null;
  open: number | null;
  prevClose: number | null;
  time: number;
  volume: number | null;
}

export interface BarsQuery {
  /** Only bars older than this. */
  before?: number;
  countBack: number;
  instrument: Instrument;
  /** Whether older prices are lowered by the dividends paid since. */
  isAdjusted?: boolean;
  /** The exchange's own days by their date, to take the place of those the source leaves out. */
  officialDays?: Map<number, Bar>;
  timeframe: Timeframe;
}
