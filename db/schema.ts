import {
  bigint,
  boolean,
  date,
  doublePrecision,
  integer,
  jsonb,
  pgSchema,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from 'void/schema-pg';
import type { InstrumentType, Market } from '../src/market/types.ts';

export const instrument = pgTable('instrument', {
  currency: text('currency').notNull(),
  delayMinutes: integer('delay_minutes').notNull().default(0),
  exchange: text('exchange').notNull(),
  id: text('id').primaryKey(),
  market: text('market').$type<Market>().notNull(),
  minTick: doublePrecision('min_tick').notNull(),
  name: text('name').notNull(),
  sourceSymbol: text('source_symbol').notNull(),
  timeZone: text('time_zone').notNull(),
  type: text('type').$type<InstrumentType>().notNull(),
});

export const quote = pgTable('quote', {
  change: doublePrecision('change'),
  changePercent: doublePrecision('change_percent'),
  high: doublePrecision('high'),
  id: text('id').primaryKey(),
  isMarketClosed: boolean('is_market_closed'),
  last: doublePrecision('last'),
  low: doublePrecision('low'),
  open: doublePrecision('open'),
  prevClose: doublePrecision('prev_close'),
  time: bigint('time', { mode: 'number' }),
  volume: doublePrecision('volume'),
});

// `void db reset` and `void db seed` empty the public schema, so everything the user made lives
// in a schema of its own.
export const userData = pgSchema('user_data');

export const watchlist = userData.table('watchlist', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  position: integer('position').notNull(),
  symbols: text('symbols').array().notNull(),
});

export const layout = userData.table('layout', {
  content: text('content').notNull(),
  id: text('id').primaryKey(),
  kind: text('kind'),
  name: text('name').notNull(),
  symbol: text('symbol'),
  timeframe: text('timeframe'),
  updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
});

export const chartNote = userData.table('chart_note', {
  alerts: jsonb('alerts').$type<unknown[]>().notNull(),
  drawings: jsonb('drawings').$type<unknown[]>().notNull(),
  symbol: text('symbol').primaryKey(),
});

// Out of that reach as well: it takes hours to collect, and some sources only have the latest day.
export const marketData = pgSchema('market_data');

/** What was collected: a day's report, a month's, or the latest state of a list. */
export const collection = marketData.table(
  'collection',
  {
    collectedAt: timestamp('collected_at', { withTimezone: true }).notNull().defaultNow(),
    date: date('date').notNull(),
    report: text('report').notNull(),
    /** 0 on a day the market was closed. */
    rowCount: integer('row_count').notNull(),
  },
  (table) => [primaryKey({ columns: [table.report, table.date] })],
);

/** Prices as they traded, with nothing adjusted. */
export const dailyPrice = marketData.table(
  'daily_price',
  {
    close: doublePrecision('close').notNull(),
    date: date('date').notNull(),
    high: doublePrecision('high').notNull(),
    low: doublePrecision('low').notNull(),
    open: doublePrecision('open').notNull(),
    symbol: text('symbol').notNull(),
    turnover: doublePrecision('turnover').notNull(),
    volume: doublePrecision('volume').notNull(),
  },
  (table) => [primaryKey({ columns: [table.symbol, table.date] })],
);

/** Net shares each kind of institution bought. */
export const institutionFlow = marketData.table(
  'institution_flow',
  {
    date: date('date').notNull(),
    dealer: doublePrecision('dealer').notNull(),
    foreign: doublePrecision('foreign').notNull(),
    symbol: text('symbol').notNull(),
    trust: doublePrecision('trust').notNull(),
  },
  (table) => [primaryKey({ columns: [table.symbol, table.date] })],
);

/** Shares bought on margin and sold short at the end of the day, in lots of 1,000. */
export const marginBalance = marketData.table(
  'margin_balance',
  {
    date: date('date').notNull(),
    margin: integer('margin').notNull(),
    marginLimit: doublePrecision('margin_limit').notNull(),
    offset: integer('offset').notNull(),
    short: integer('short').notNull(),
    symbol: text('symbol').notNull(),
  },
  (table) => [primaryKey({ columns: [table.symbol, table.date] })],
);

/** What a price before `date` is multiplied by to compare with one from then on. */
export const priceAdjustment = marketData.table(
  'price_adjustment',
  {
    date: date('date').notNull(),
    factor: doublePrecision('factor').notNull(),
    reason: text('reason').notNull(),
    symbol: text('symbol').notNull(),
  },
  (table) => [primaryKey({ columns: [table.symbol, table.date, table.reason] })],
);

export default { chartNote, instrument, layout, quote, watchlist };
