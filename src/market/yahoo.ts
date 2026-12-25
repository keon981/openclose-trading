import YahooFinance from 'yahoo-finance2';
import type { ChartResultArray } from 'yahoo-finance2/modules/chart';
import type { Quote } from 'yahoo-finance2/modules/quote';
import { alignToSession, mergeBars, startOfPeriod, type TradingPeriod } from './bars.ts';
import { scaleBar } from './dividends.ts';
import { getMinutesPerDay, getTradingDate, type TradingCalendar } from './sessions.ts';
import type {
  Bar,
  BarsQuery,
  Instrument,
  InstrumentType,
  Market,
  QuoteSnapshot,
  SymbolMatch,
  Timeframe,
} from './types.ts';

export type YahooClient = InstanceType<typeof YahooFinance>;

type YahooDay = ChartResultArray['quotes'][number];

interface IntervalRule {
  interval: '1d' | '1h' | '1m' | '1mo' | '1wk' | '5m' | '15m' | '30m';
  /** How far back Yahoo keeps this interval. */
  maxAge: number;
  /** The longest range one request may ask for. */
  maxSpan: number;
  /** Set on the intervals a day long or more. */
  unit?: 'day' | 'month' | 'week';
  width: number;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const FOREVER = Number.POSITIVE_INFINITY;

/** Yahoo refuses a range that reaches past its limit, so each limit is kept a day short. */
const INTERVAL_RULES: Record<Timeframe, IntervalRule> = {
  '1M': { interval: '1mo', maxAge: FOREVER, maxSpan: FOREVER, unit: 'month', width: 31 * DAY },
  '1d': { interval: '1d', maxAge: FOREVER, maxSpan: FOREVER, unit: 'day', width: DAY },
  '1h': { interval: '1h', maxAge: 729 * DAY, maxSpan: 729 * DAY, width: HOUR },
  '1m': { interval: '1m', maxAge: 29 * DAY, maxSpan: 7 * DAY, width: MINUTE },
  '1w': { interval: '1wk', maxAge: FOREVER, maxSpan: FOREVER, unit: 'week', width: 7 * DAY },
  '5m': { interval: '5m', maxAge: 59 * DAY, maxSpan: 59 * DAY, width: 5 * MINUTE },
  '15m': { interval: '15m', maxAge: 59 * DAY, maxSpan: 59 * DAY, width: 15 * MINUTE },
  '30m': { interval: '30m', maxAge: 59 * DAY, maxSpan: 59 * DAY, width: 30 * MINUTE },
};

/**
 * Yahoo leaves months out of its monthly futures bars, adjusts a week or month as a whole when a
 * dividend falls within it, and leaves a day it has no prices for out of the week and the month,
 * which for Taiwan can be filled in. All of these are built from the daily bars.
 */
const getIntervalRule = (
  market: Market,
  timeframe: Timeframe,
  isAdjusted: boolean,
): IntervalRule => {
  const rule = INTERVAL_RULES[timeframe];
  const isBuiltFromDays =
    (rule.unit !== undefined && (isAdjusted || market === 'tw')) ||
    (market === 'futures' && timeframe === '1M');
  return isBuiltFromDays ? { ...rule, interval: '1d' } : rule;
};

/** Room for weekends and the longest holidays. */
const HOLIDAY_SLACK = 12 * DAY;

const INSTRUMENT_TYPES: Partial<Record<string, InstrumentType>> = {
  EQUITY: 'stock',
  ETF: 'etf',
  FUTURE: 'futures',
  INDEX: 'index',
};

const US_EXCHANGES = new Set([
  'ASE',
  'BTS',
  'CBT',
  'CGI',
  'CME',
  'CMX',
  'CXI',
  'DJI',
  'NCM',
  'NGM',
  'NIM',
  'NMS',
  'NYB',
  'NYM',
  'NYQ',
  'NYS',
  'OQB',
  'OQX',
  'PCX',
  'PNK',
  'SNP',
  'WCB',
]);

export const createYahooClient = (): YahooClient =>
  new YahooFinance({
    suppressNotices: ['yahooSurvey', 'ripHistorical'],
    versionCheck: false,
  });

const readTradingPeriods = (meta: ChartResultArray['meta']): TradingPeriod[] => {
  const periods: unknown = meta.tradingPeriods;
  return Array.isArray(periods)
    ? (periods.flat() as TradingPeriod[]).map(({ end, start }) => ({
        end: end * 1000,
        start: start * 1000,
      }))
    : [];
};

/** What a day's prices are multiplied by to take out the dividends paid since. */
const getDividendFactor = ({ adjclose, close }: Pick<YahooDay, 'adjclose' | 'close'>): number =>
  adjclose && close ? adjclose / close : 1;

/** A day without all its prices, or with the last one repeated as if there had been no trading. */
const isEmptyDay = ({ close, high, low, open, volume }: YahooDay): boolean =>
  !open || high === null || low === null || close === null || (!volume && high === low);

/**
 * Yahoo has no prices for a day now and then, at times for the whole market. The exchange's take
 * their place, scaled by the splits and dividends since as the day beside them is.
 */
const fillDays = (
  { events, quotes }: ChartResultArray,
  officialDays: Map<number, Bar>,
  calendar: TradingCalendar,
): YahooDay[] => {
  const getDate = ({ date }: Pick<YahooDay, 'date'>): number =>
    getTradingDate(date.getTime(), calendar);
  const exDates = new Set([...(events?.dividends ?? []), ...(events?.splits ?? [])].map(getDate));
  return quotes.map((quote, index) => {
    const official = officialDays.get(getDate(quote));
    if (!official || !isEmptyDay(quote)) {
      return quote;
    }
    const before = quotes.slice(0, index).findLast((day) => !isEmptyDay(day));
    const next = quotes.slice(index + 1).find((day) => !isEmptyDay(day));
    // What is paid out on the next day still counts for this one, as it does for the day before.
    const beside = next && !exDates.has(getDate(next)) ? next : (before ?? next);
    const known = beside && officialDays.get(getDate(beside));
    const scale = known && beside.close ? beside.close / known.close : 1;
    const { close, high, low, open, volume } = scaleBar(official, scale);
    const adjclose = close * (beside ? getDividendFactor(beside) : 1);
    return { adjclose, close, date: quote.date, high, low, open, volume };
  });
};

export const toBars = (
  { meta, quotes }: ChartResultArray,
  instrument: Pick<Instrument, 'market' | 'timeZone' | 'type'>,
  timeframe: Timeframe,
  isAdjusted = false,
): Bar[] => {
  const { unit, width } = getIntervalRule(instrument.market, timeframe, isAdjusted);
  const periods = readTradingPeriods(meta);

  const bars = quotes.flatMap(({ adjclose, close, date, high, low, open, volume }, index) => {
    // An open it does not have can also come as 0.
    if (!open || high === null || low === null) {
      return [];
    }
    // On a day without trading Yahoo repeats the last price; an index never has a volume.
    if (unit && instrument.type !== 'index' && !volume && high === low) {
      return [];
    }
    // The newest daily bar can come without its close.
    const price = close ?? (unit && index === quotes.length - 1 ? meta.regularMarketPrice : null);
    if (price === null) {
      return [];
    }
    const time = date.getTime();
    const bar = {
      close: price,
      high: Math.max(high, price),
      low: Math.min(low, price),
      open,
      time: unit
        ? startOfPeriod(getTradingDate(time, instrument), unit)
        : alignToSession(time, width, periods),
      volume: volume ?? 0,
    };
    return isAdjusted && unit ? scaleBar(bar, getDividendFactor({ adjclose, close })) : bar;
  });
  return mergeBars(bars);
};

/** A range long enough to hold `countBack` bars of the instrument's trading hours. */
const estimateSpan = (instrument: Instrument, rule: IntervalRule, countBack: number): number => {
  if (rule.unit === 'month' || rule.unit === 'week') {
    return countBack * rule.width + HOLIDAY_SLACK;
  }
  const tradingDays = rule.unit
    ? countBack
    : (countBack * rule.width) / (getMinutesPerDay(instrument) * MINUTE);
  return tradingDays * 1.5 * DAY + HOLIDAY_SLACK;
};

const isEmptyRange = (error: unknown): boolean =>
  error instanceof Error && error.message.startsWith("Data doesn't exist");

/**
 * Up to `countBack` bars older than `before`, oldest first. Looks further back while a range holds
 * none, so an empty answer means the history starts here.
 */
export const fetchYahooBars = async (
  client: YahooClient,
  { before, countBack, instrument, isAdjusted = false, officialDays, timeframe }: BarsQuery,
  now = Date.now(),
): Promise<Bar[]> => {
  const rule = getIntervalRule(instrument.market, timeframe, isAdjusted);
  const oldest = Math.max(0, now - rule.maxAge);
  let span = Math.min(estimateSpan(instrument, rule, countBack), rule.maxSpan);
  let to = before ?? now;

  while (to > oldest) {
    const from = Math.max(oldest, to - span);
    let bars: Bar[] = [];
    try {
      const chart = await client.chart(instrument.sourceSymbol, {
        includePrePost: false,
        interval: rule.interval,
        period1: new Date(from),
        // Without an end the answer includes the bar now forming.
        ...(before === undefined && to === now ? {} : { period2: new Date(to) }),
      });
      const quotes =
        officialDays && rule.unit ? fillDays(chart, officialDays, instrument) : chart.quotes;
      bars = toBars({ ...chart, quotes }, instrument, timeframe, isAdjusted);
    } catch (error) {
      if (!isEmptyRange(error)) {
        throw error;
      }
    }
    const older = before === undefined ? bars : bars.filter(({ time }) => time < before);
    if (older.length > 0) {
      return older.slice(-countBack);
    }
    to = from;
    span = Math.min(span * 4, rule.maxSpan);
  }
  return [];
};

/** The dividend factor of each trading day intraday bars can reach back to. */
export const fetchDividendFactors = async (
  client: YahooClient,
  instrument: Instrument,
  now = Date.now(),
): Promise<Map<number, number>> => {
  const { quotes } = await client.chart(instrument.sourceSymbol, {
    interval: '1d',
    period1: new Date(now - INTERVAL_RULES['1h'].maxAge),
  });
  return new Map(
    quotes.flatMap((quote) =>
      quote.close && quote.adjclose
        ? [[getTradingDate(quote.date.getTime(), instrument), getDividendFactor(quote)]]
        : [],
    ),
  );
};

export const toQuoteSnapshot = (
  id: string,
  quote: Quote,
  now = Date.now(),
): QuoteSnapshot | null => {
  const last = quote.regularMarketPrice;
  if (last === undefined) {
    return null;
  }
  const change = quote.regularMarketChange ?? 0;
  const time = quote.regularMarketTime?.getTime() ?? now;
  // After the close, the day's last prices are still on their way for as long as the source is late.
  const isDayComplete = now - time >= quote.exchangeDataDelayedBy * MINUTE;
  return {
    change,
    changePercent: quote.regularMarketChangePercent ?? 0,
    high: quote.regularMarketDayHigh ?? null,
    id,
    isMarketClosed: quote.marketState !== 'REGULAR' && isDayComplete,
    last,
    low: quote.regularMarketDayLow ?? null,
    open: quote.regularMarketOpen ?? null,
    // Yahoo's own previous close of an index can be days old; the change is always right.
    prevClose: last - change,
    time,
    volume: quote.regularMarketVolume ?? null,
  };
};

export const fetchYahooQuotes = async (
  client: YahooClient,
  instruments: Instrument[],
): Promise<QuoteSnapshot[]> => {
  const ids = new Map(instruments.map(({ id, sourceSymbol }) => [sourceSymbol, id]));
  const quotes = await client.quote([...ids.keys()]);
  return quotes.flatMap((quote) => {
    const id = ids.get(quote.symbol);
    return (id && toQuoteSnapshot(id, quote)) || [];
  });
};

/** The US stocks, funds, indices and futures among `symbols`; what Yahoo does not know is left out. */
export const fetchUsInstruments = async (
  client: YahooClient,
  symbols: string[],
): Promise<Instrument[]> => {
  const quotes = await client.quote(symbols);
  return quotes.flatMap((quote) => {
    const type = INSTRUMENT_TYPES[quote.quoteType];
    if (!type || !US_EXCHANGES.has(quote.exchange)) {
      return [];
    }
    return {
      currency: quote.currency ?? 'USD',
      delayMinutes: quote.exchangeDataDelayedBy,
      exchange: quote.fullExchangeName,
      id: quote.symbol,
      market: type === 'futures' ? 'futures' : 'us',
      minTick: 10 ** -(quote.priceHint ?? 2),
      name: quote.longName ?? quote.shortName ?? quote.symbol,
      sourceSymbol: quote.symbol,
      timeZone: quote.exchangeTimezoneName,
      type,
    } satisfies Instrument;
  });
};

export const searchYahoo = async (
  client: YahooClient,
  query: string,
  limit: number,
): Promise<SymbolMatch[]> => {
  const { quotes } = await client.search(query, { newsCount: 0, quotesCount: limit });
  return quotes.flatMap((quote) => {
    if (!('symbol' in quote) || !quote.isYahooFinance) {
      return [];
    }
    const type = INSTRUMENT_TYPES[quote.quoteType];
    if (!type || !US_EXCHANGES.has(quote.exchange)) {
      return [];
    }
    return {
      exchange: quote.exchDisp ?? quote.exchange,
      id: quote.symbol,
      name: quote.longname ?? quote.shortname ?? quote.symbol,
      type,
    };
  });
};
