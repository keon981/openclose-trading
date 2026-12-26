/** `futures` are those of the US, `taifex` those of Taiwan. */
export type Market = 'crypto' | 'futures' | 'taifex' | 'tw' | 'us';

export type InstrumentType =
  | 'bond_etf'
  | 'crypto'
  | 'etf'
  | 'etn'
  | 'futures'
  | 'index'
  | 'preferred'
  | 'reit'
  | 'stock'
  | 'tdr';

/** What the Taiwan exchanges trade in the price steps of a fund. */
export const isTaiwanFundType = (type?: string): boolean =>
  type === 'bond_etf' || type === 'etf' || type === 'etn' || type === 'reit';

/** What they trade in the price steps of a stock. */
export const isTaiwanEquityType = (type?: string): boolean =>
  type === 'preferred' || type === 'stock' || type === 'tdr';

/** Whatever they list, but for an index. A US stock or fund has one of these types as well. */
export const isTaiwanSecurityType = (type?: string): boolean =>
  isTaiwanEquityType(type) || isTaiwanFundType(type);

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

export type BarSource = 'binance' | 'finmind' | 'fubon' | 'fugle' | 'yahoo';

/** Bars with where they are from. */
export interface SourcedBars {
  bars: Bar[];
  /**
   * Whether newer bars are left out as the source went on without lowering its older prices by what
   * was paid out, and is no longer asked.
   */
  isAwaitingAdjustment?: boolean;
  /** Whether newer bars are missing because the source has no requests left. */
  isLimited?: boolean;
  /** Whether another source stands in for the usual one, which has no requests left for now. */
  isStandIn: boolean;
  /** Why another one stands in, for the user. */
  reason?: string;
  source: BarSource;
}

export interface BarsQuery {
  /** Only bars older than this. */
  before?: number;
  countBack: number;
  instrument: Instrument;
  /** Whether older prices are lowered by the dividends paid since. */
  isAdjusted?: boolean;
  timeframe: Timeframe;
}
