import {
  bigint,
  boolean,
  date,
  doublePrecision,
  foreignKey,
  integer,
  jsonb,
  pgSchema,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from 'void/schema-pg';
import type { FuturesSession, Investor, PositionKind } from '../src/market/derivatives.ts';
import type { ScreenConditions, StockMetrics } from '../src/market/screening.ts';
import type { BarSource, InstrumentType, Market } from '../src/market/types.ts';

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

/** A set of conditions to pick stocks by. */
export const screen = userData.table('screen', {
  conditions: jsonb('conditions').$type<ScreenConditions>().notNull(),
  id: text('id').primaryKey(),
  name: text('name').notNull(),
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

/** Where the daily bars of a Taiwan stock on a watchlist are from. */
export const savedSeries = marketData.table(
  'saved_series',
  {
    /** When the source was last asked for new days. */
    checkedAt: bigint('checked_at', { mode: 'number' }).notNull(),
    isAdjusted: boolean('is_adjusted').notNull(),
    source: text('source').$type<BarSource>().notNull(),
    symbol: text('symbol').notNull(),
  },
  (table) => [primaryKey({ columns: [table.symbol, table.isAdjusted] })],
);

/** The bars themselves, as the source gave them. They go with their series. */
export const savedBar = marketData.table(
  'saved_bar',
  {
    close: doublePrecision('close').notNull(),
    date: date('date').notNull(),
    high: doublePrecision('high').notNull(),
    isAdjusted: boolean('is_adjusted').notNull(),
    low: doublePrecision('low').notNull(),
    open: doublePrecision('open').notNull(),
    symbol: text('symbol').notNull(),
    volume: doublePrecision('volume').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.symbol, table.isAdjusted, table.date] }),
    foreignKey({
      columns: [table.symbol, table.isAdjusted],
      foreignColumns: [savedSeries.symbol, savedSeries.isAdjusted],
    }).onDelete('cascade'),
  ],
);

/** What else is kept of a Taiwan stock on a watchlist, a whole report to a row. */
export const savedReport = marketData.table(
  'saved_report',
  {
    /** When the source was last asked. */
    checkedAt: bigint('checked_at', { mode: 'number' }).notNull(),
    kind: text('kind').notNull(),
    rows: jsonb('rows').$type<unknown[]>().notNull(),
    symbol: text('symbol').notNull(),
  },
  (table) => [primaryKey({ columns: [table.symbol, table.kind] })],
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

/** Ratios at the close of the newest day. */
export const valuation = marketData.table('valuation', {
  date: date('date').notNull(),
  dividendYield: doublePrecision('dividend_yield'),
  pbRatio: doublePrecision('pb_ratio'),
  peRatio: doublePrecision('pe_ratio'),
  symbol: text('symbol').primaryKey(),
});

/** In thousands of dollars, with its changes in percent. */
export const monthlyRevenue = marketData.table(
  'monthly_revenue',
  {
    changeCumulative: doublePrecision('change_cumulative'),
    changeMonth: doublePrecision('change_month'),
    changeYear: doublePrecision('change_year'),
    industry: text('industry').notNull(),
    month: date('month').notNull(),
    revenue: doublePrecision('revenue').notNull(),
    symbol: text('symbol').notNull(),
  },
  (table) => [primaryKey({ columns: [table.symbol, table.month] })],
);

/** Holders and their share in percent at the end of a week, by size of holding, smallest first. */
export const holderDistribution = marketData.table(
  'holder_distribution',
  {
    date: date('date').notNull(),
    holders: integer('holders').array().notNull(),
    percents: doublePrecision('percents').array().notNull(),
    symbol: text('symbol').notNull(),
  },
  (table) => [primaryKey({ columns: [table.symbol, table.date] })],
);

/** What a stock can be picked by, worked out from everything above. */
export const screenMetric = marketData.table('screen_metric', {
  metrics: jsonb('metrics').$type<StockMetrics>().notNull(),
  symbol: text('symbol').primaryKey(),
});

export const futuresPrice = marketData.table(
  'futures_price',
  {
    close: doublePrecision('close').notNull(),
    contract: text('contract').notNull(),
    date: date('date').notNull(),
    high: doublePrecision('high').notNull(),
    low: doublePrecision('low').notNull(),
    open: doublePrecision('open').notNull(),
    openInterest: integer('open_interest'),
    product: text('product').notNull(),
    session: text('session').$type<FuturesSession>().notNull(),
    settlement: doublePrecision('settlement'),
    volume: integer('volume').notNull(),
  },
  (table) => [primaryKey({ columns: [table.product, table.date, table.contract, table.session] })],
);

/** What the institutions hold of index futures and options: contracts, and thousands of dollars. */
export const institutionPosition = marketData.table(
  'institution_position',
  {
    date: date('date').notNull(),
    investor: text('investor').$type<Investor>().notNull(),
    kind: text('kind').$type<PositionKind>().notNull(),
    longAmount: doublePrecision('long_amount').notNull(),
    longContracts: integer('long_contracts').notNull(),
    product: text('product').notNull(),
    shortAmount: doublePrecision('short_amount').notNull(),
    shortContracts: integer('short_contracts').notNull(),
  },
  (table) => [primaryKey({ columns: [table.product, table.kind, table.date, table.investor] })],
);

export const largeTraderPosition = marketData.table(
  'large_trader_position',
  {
    contract: text('contract').notNull(),
    date: date('date').notNull(),
    isInstitutional: boolean('is_institutional').notNull(),
    openInterest: integer('open_interest').notNull(),
    product: text('product').notNull(),
    top10Long: integer('top10_long').notNull(),
    top10Short: integer('top10_short').notNull(),
    top5Long: integer('top5_long').notNull(),
    top5Short: integer('top5_short').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.product, table.date, table.contract, table.isInstitutional] }),
  ],
);

export const optionPrice = marketData.table(
  'option_price',
  {
    ask: doublePrecision('ask'),
    bid: doublePrecision('bid'),
    close: doublePrecision('close'),
    contract: text('contract').notNull(),
    date: date('date').notNull(),
    delta: doublePrecision('delta'),
    expiresOn: date('expires_on'),
    openInterest: integer('open_interest').notNull(),
    settlement: doublePrecision('settlement'),
    side: text('side').$type<'call' | 'put'>().notNull(),
    strike: doublePrecision('strike').notNull(),
    volume: integer('volume').notNull(),
  },
  (table) => [primaryKey({ columns: [table.date, table.contract, table.strike, table.side] })],
);

/** Of the index options, by volume and by open interest. */
export const putCallRatio = marketData.table('put_call_ratio', {
  callOpenInterest: integer('call_open_interest').notNull(),
  callVolume: integer('call_volume').notNull(),
  date: date('date').primaryKey(),
  putOpenInterest: integer('put_open_interest').notNull(),
  putVolume: integer('put_volume').notNull(),
});

export default { chartNote, instrument, layout, quote, watchlist };
