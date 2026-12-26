import { mergeBars } from './bars.ts';
import type { Bar, Instrument, QuoteSnapshot } from './types.ts';

interface FuturesProductRules {
  /** The date its prices are read from. */
  from: string;
  /** What one contract takes to open, in dollars. */
  initialMargin: number;
  /** What the account must keep for one contract, in dollars. */
  maintenanceMargin: number;
  minTick: number;
  name: string;
  /** What one point is worth, in dollars. */
  pointValue: number;
  /** The start of its symbol on TradingView. */
  symbol: string;
}

/**
 * Taiwan's index futures by the code the exchange reports them under. The margins are those of
 * https://www.taifex.com.tw/cht/5/indexMarging, updated on 2026-08-12 and read on 2026-12-27. The
 * exchange changes them from time to time, and a backtest takes these for all of its years.
 */
export const FUTURES_PRODUCTS = {
  TX: {
    from: '2010-01-01',
    initialMargin: 701_000,
    maintenanceMargin: 538_000,
    minTick: 1,
    name: '台指期',
    pointValue: 200,
    symbol: 'TXF',
  },
  MTX: {
    from: '2010-01-01',
    initialMargin: 175_250,
    maintenanceMargin: 134_500,
    minTick: 1,
    name: '小台指',
    pointValue: 50,
    symbol: 'MXF',
  },
  TMF: {
    from: '2024-07-29',
    initialMargin: 35_050,
    maintenanceMargin: 26_900,
    minTick: 1,
    name: '微台指',
    pointValue: 10,
    symbol: 'TMF',
  },
  TE: {
    from: '2010-01-01',
    initialMargin: 978_000,
    maintenanceMargin: 750_000,
    minTick: 0.05,
    name: '電子期',
    pointValue: 4000,
    symbol: 'EXF',
  },
  TF: {
    from: '2010-01-01',
    initialMargin: 158_000,
    maintenanceMargin: 122_000,
    minTick: 0.2,
    name: '金融期',
    pointValue: 1000,
    symbol: 'FXF',
  },
} satisfies Record<string, FuturesProductRules>;

export type FuturesProduct = keyof typeof FUTURES_PRODUCTS;

export const FUTURES_PRODUCT_CODES = Object.keys(FUTURES_PRODUCTS) as FuturesProduct[];

export interface ContractSession extends Omit<Bar, 'time'> {
  date: string;
  session: 'day' | 'night';
  settlement: number | null;
}

/** The prices of one session of the contract that was the nearest by then. */
export interface NearestSession extends Omit<Bar, 'time'> {
  contract: string;
  date: string;
}

/** What a contract ended its day session at. */
export interface ContractEnd {
  close: number;
  contract: string;
  date: string;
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

const FUTURES_BY_ID = new Map(TAIWAN_FUTURES.map((instrument) => [instrument.id, instrument]));

/** Whether a symbol goes from one contract to the next on Taiwan's futures exchange. */
export const isTaiwanFutures = (symbol: string): boolean => FUTURES_BY_ID.has(symbol);

/** The margins of one contract, in dollars. Undefined for what is not one of Taiwan's futures. */
export const getFuturesMargin = (
  symbol: string,
): { initial: number; maintenance: number } | undefined => {
  const instrument = FUTURES_BY_ID.get(symbol);
  if (!instrument) {
    return undefined;
  }
  const { initialMargin, maintenanceMargin } =
    FUTURES_PRODUCTS[readFuturesSource(instrument).product];
  return { initial: initialMargin, maintenance: maintenanceMargin };
};

/**
 * How much more the `next` contract was worth than `last` at the end of the same day; 0 when one of
 * them has no price then. Both settlement prices, or both closes, as a contract has no settlement
 * price on the day it expires: one of each would add what the two are apart by themselves.
 */
const getRolloverGap = (last: ContractEnd | undefined, next: ContractEnd | undefined): number => {
  if (!last || !next) {
    return 0;
  }
  return last.settlement !== null && next.settlement !== null
    ? next.settlement - last.settlement
    : next.close - last.close;
};

/**
 * Takes the difference between two contracts out of the prices before each change from one to the
 * next, as TradingView's B-ADJ does: the newest contract keeps its prices, and all before it are
 * moved by the same number of points. `sessions` run from the oldest on; `ends` are of both contracts
 * on the last day of each.
 */
export const adjustFuturesRollover = (
  sessions: NearestSession[],
  ends: ContractEnd[],
): NearestSession[] => {
  const known = new Map(ends.map((end) => [`${end.date}|${end.contract}`, end]));
  let next = sessions.at(-1)?.contract;
  let gap = 0;
  // Without the traces that adding fractions leaves.
  const move = (price: number): number => Math.round((price + gap) * 100) / 100;
  return sessions
    .toReversed()
    .map((session) => {
      const { close, contract, date, high, low, open } = session;
      if (contract !== next) {
        gap += getRolloverGap(known.get(`${date}|${contract}`), known.get(`${date}|${next}`));
        next = contract;
      }
      return {
        ...session,
        close: move(close),
        high: move(high),
        low: move(low),
        open: move(open),
      };
    })
    .toReversed();
};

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
