import {
  bigint,
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgSchema,
  pgTable,
  text,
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

export default { chartNote, instrument, layout, quote, watchlist };
