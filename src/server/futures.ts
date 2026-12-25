import { sql } from 'void/db';
import { futuresPrice } from '../../db/schema.ts';
import { mergeBars, startOfPeriod } from '../market/bars.ts';
import {
  getFuturesQuote,
  isBeforeOpening,
  readFuturesSource,
  type ContractSession,
} from '../market/taiwan-futures.ts';
import type { Bar, BarsQuery, Instrument, QuoteSnapshot, Timeframe } from '../market/types.ts';
import { queryRows } from './query.ts';

interface SessionPrices extends Omit<Bar, 'time'> {
  date: string;
}

const UNITS: Partial<Record<Timeframe, 'day' | 'month' | 'week'>> = {
  '1M': 'month',
  '1d': 'day',
  '1w': 'week',
};

/**
 * Bars of whichever contract settles next on each day, the night session first. The exchange
 * reports by session, so there are none shorter than a day.
 */
export const loadFuturesBars = async ({
  before = Infinity,
  countBack,
  instrument,
  timeframe,
}: BarsQuery): Promise<Bar[]> => {
  const unit = UNITS[timeframe];
  if (!unit) {
    return [];
  }
  const { isDaySession, product } = readFuturesSource(instrument);
  const isWanted = sql`product = ${product} and (session = 'day' or ${!isDaySession})`;
  const sessions = await queryRows<SessionPrices>(sql`
    select date::text as date, open, high, low, close, volume
    from ${futuresPrice}
    join (
      select date, min(contract) as contract from ${futuresPrice} where ${isWanted} group by date
    ) as nearest using (date, contract)
    where ${isWanted}
    order by date, session desc
  `);
  const bars = sessions.map(({ date, ...prices }) => ({
    ...prices,
    time: startOfPeriod(Date.parse(date), unit),
  }));
  return mergeBars(bars)
    .filter(({ time }) => time < before)
    .slice(-countBack);
};

const loadQuote = async (instrument: Instrument): Promise<QuoteSnapshot | undefined> => {
  const { isDaySession, product } = readFuturesSource(instrument);
  const isWanted = sql`product = ${product} and (session = 'day' or ${!isDaySession})`;
  const [sessions, [newest]] = await Promise.all([
    queryRows<ContractSession>(sql`
      select date::text as date, open, high, low, close, volume, session, settlement
      from ${futuresPrice}
      where ${isWanted} and contract = (
        select contract from ${futuresPrice} where ${isWanted} order by date desc, contract limit 1
      )
      order by date desc, session
      limit 4
    `),
    queryRows<{ date: string }>(sql`
      select max(date)::text as date from ${futuresPrice} where product = ${product}
    `),
  ]);
  return getFuturesQuote(instrument.id, sessions, isBeforeOpening(newest.date));
};

/** Where futures stand after the last session collected. */
export const loadFuturesQuotes = async (instruments: Instrument[]): Promise<QuoteSnapshot[]> => {
  const quotes = await Promise.all(instruments.map(loadQuote));
  return quotes.filter((quote) => quote !== undefined);
};
