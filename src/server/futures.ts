import { sql } from 'void/db';
import { futuresPrice } from '../../db/schema.ts';
import { mergeBars, startOfPeriod } from '../market/bars.ts';
import { isTaiwanFuturesClosed } from '../market/sessions.ts';
import {
  adjustFuturesRollover,
  getFuturesQuote,
  readFuturesSource,
  type ContractEnd,
  type ContractSession,
  type NearestSession,
} from '../market/taiwan-futures.ts';
import type { Bar, BarsQuery, Instrument, QuoteSnapshot, Timeframe } from '../market/types.ts';
import { queryRows } from './query.ts';

const UNITS: Partial<Record<Timeframe, 'day' | 'month' | 'week'>> = {
  '1M': 'month',
  '1d': 'day',
  '1w': 'week',
};

/** Which sessions an instrument counts, and the contract that settles next on each day of them. */
const describeSource = (instrument: Instrument) => {
  const { isDaySession, product } = readFuturesSource(instrument);
  const isWanted = sql`product = ${product} and (session = 'day' or ${!isDaySession})`;
  const nearest = sql`
    select date, min(contract) as contract from ${futuresPrice} where ${isWanted} group by date
  `;
  return { isWanted, nearest, product };
};

/** What both contracts ended at on the last day before each change from one to the next. */
const loadRolloverEnds = async (instrument: Instrument): Promise<ContractEnd[]> => {
  const { nearest, product } = describeSource(instrument);
  return queryRows<ContractEnd>(sql`
    with change as (
      select date, contract as last, lead(contract) over (order by date) as next
      from (${nearest}) as nearest
    )
    select price.date::text as date, contract, close, settlement
    from ${futuresPrice} as price
    join change on change.date = price.date and contract in (last, next)
    where product = ${product} and session = 'day' and last <> next
  `);
};

/**
 * Bars of whichever contract settles next on each day, the night session first. The exchange
 * reports by session, so there are none shorter than a day. Adjusted before they are put together,
 * as a week or a month can have two contracts in it.
 */
export const loadFuturesBars = async ({
  before = Infinity,
  countBack,
  instrument,
  isAdjusted,
  timeframe,
}: BarsQuery): Promise<Bar[]> => {
  const unit = UNITS[timeframe];
  if (!unit) {
    return [];
  }
  const { isWanted, nearest } = describeSource(instrument);
  const sessions = await queryRows<NearestSession>(sql`
    select date::text as date, contract, open, high, low, close, volume
    from ${futuresPrice}
    join (${nearest}) as nearest using (date, contract)
    where ${isWanted}
    order by date, session desc
  `);
  const shown = isAdjusted
    ? adjustFuturesRollover(sessions, await loadRolloverEnds(instrument))
    : sessions;
  const bars = shown.map(({ close, date, high, low, open, volume }) => ({
    close,
    high,
    low,
    open,
    time: startOfPeriod(Date.parse(date), unit),
    volume,
  }));
  return mergeBars(bars)
    .filter(({ time }) => time < before)
    .slice(-countBack);
};

/**
 * The contract of the newest bar, against its own settlement of the day before. Right after a
 * contract settled that is not the one of the bar before, whose price would add the difference
 * between the two contracts to the change.
 */
const loadQuote = async (instrument: Instrument): Promise<QuoteSnapshot | undefined> => {
  const { isWanted, nearest, product } = describeSource(instrument);
  const [sessions, [newest]] = await Promise.all([
    queryRows<ContractSession>(sql`
      select date::text as date, open, high, low, close, volume, session, settlement
      from ${futuresPrice}
      where ${isWanted} and contract = (
        select contract from (${nearest}) as nearest order by date desc limit 1
      )
      order by date desc, session
      limit 4
    `),
    queryRows<{ date: string }>(sql`
      select max(date)::text as date from ${futuresPrice} where product = ${product}
    `),
  ]);
  return getFuturesQuote(instrument.id, sessions, isTaiwanFuturesClosed(instrument, newest.date));
};

/** Where futures stand after the last session collected. */
export const loadFuturesQuotes = async (instruments: Instrument[]): Promise<QuoteSnapshot[]> => {
  const quotes = await Promise.all(instruments.map(loadQuote));
  return quotes.filter((quote) => quote !== undefined);
};
