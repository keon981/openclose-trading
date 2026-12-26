import { mergeBars } from './bars.ts';
import type { Bar, Instrument, QuoteSnapshot } from './types.ts';

interface FuturesProductRules {
  /** The date its prices are read from. */
  from: string;
  minTick: number;
  name: string;
  /** What one point is worth, in dollars. */
  pointValue: number;
  /** The start of its symbol on TradingView. */
  symbol: string;
}

/** Taiwan's index futures by the code the exchange reports them under. */
export const FUTURES_PRODUCTS = {
  TX: { from: '2010-01-01', minTick: 1, name: '台指期', pointValue: 200, symbol: 'TXF' },
  MTX: { from: '2010-01-01', minTick: 1, name: '小台指', pointValue: 50, symbol: 'MXF' },
  TMF: { from: '2024-07-29', minTick: 1, name: '微台指', pointValue: 10, symbol: 'TMF' },
  TE: { from: '2010-01-01', minTick: 0.05, name: '電子期', pointValue: 4000, symbol: 'EXF' },
  TF: { from: '2010-01-01', minTick: 0.2, name: '金融期', pointValue: 1000, symbol: 'FXF' },
} satisfies Record<string, FuturesProductRules>;

export type FuturesProduct = keyof typeof FUTURES_PRODUCTS;

export const FUTURES_PRODUCT_CODES = Object.keys(FUTURES_PRODUCTS) as FuturesProduct[];

export interface ContractSession extends Omit<Bar, 'time'> {
  date: string;
  session: 'day' | 'night';
  settlement: number | null;
}

const DAY = 24 * 60 * 60_000;
const DAY_SESSION = ':day';

/** Which product a symbol follows, and whether it leaves the night session out. */
export const readFuturesSource = ({
  sourceSymbol,
}: Pick<Instrument, 'sourceSymbol'>): { isDaySession: boolean; product: FuturesProduct } => ({
  isDaySession: sourceSymbol.endsWith(DAY_SESSION),
  product: sourceSymbol.replace(DAY_SESSION, '') as FuturesProduct,
});

const TAIFEX = {
  currency: 'TWD',
  // Prices come once a session is over.
  delayMinutes: 24 * 60,
  exchange: 'TAIFEX',
  market: 'taifex',
  timeZone: 'Asia/Taipei',
  type: 'futures',
} as const;

/** The nearest month of each product, over the whole day and over its day session alone. */
export const TAIWAN_FUTURES: Instrument[] = FUTURES_PRODUCT_CODES.flatMap((product) => {
  const { minTick, name, symbol } = FUTURES_PRODUCTS[product];
  return [
    { ...TAIFEX, id: `${symbol}1!`, minTick, name: `${name}近月`, sourceSymbol: product },
    {
      ...TAIFEX,
      id: `${symbol}D1!`,
      minTick,
      name: `${name}近月（日盤）`,
      sourceSymbol: `${product}${DAY_SESSION}`,
    },
  ];
});

/**
 * Whether the market has yet to open for the newest day with prices, which says nothing of the hours
 * it trades: `isTaiwanFuturesClosed` has those as well. A night counts towards the trading day after it, so the
 * newest date with prices is the next day the market opens, however many holidays away.
 */
export const isBeforeOpening = (newestDate: string, now = Date.now()): boolean =>
  now < Date.parse(`${newestDate}T08:45+08:00`);

/**
 * Where a contract stands after its last session, against the settlement price of the day before.
 * `sessions` are its newest, the last day first and a day's own session before its night.
 */
export const getFuturesQuote = (
  id: string,
  sessions: ContractSession[],
  isMarketClosed: boolean,
): QuoteSnapshot | undefined => {
  const newest = sessions.at(0);
  const settled = sessions.find(
    ({ date, settlement }) => date !== newest?.date && settlement !== null,
  );
  if (!newest || !settled?.settlement) {
    return undefined;
  }
  const [{ close, high, low, open, volume }] = mergeBars(
    sessions
      .filter(({ date }) => date === newest.date)
      .toReversed()
      .map((session) => ({ ...session, time: 0 })),
  );
  const change = close - settled.settlement;
  return {
    change,
    changePercent: (change / settled.settlement) * 100,
    high,
    id,
    isMarketClosed,
    last: close,
    low,
    open,
    prevClose: settled.settlement,
    // A night belongs to the trading day after it, which can be days away.
    time:
      newest.session === 'day'
        ? Date.parse(`${newest.date}T13:45+08:00`)
        : Date.parse(`${settled.date}T05:00+08:00`) + DAY,
    volume,
  };
};
