import { db, sql } from 'void/db';
import { quote } from '../../db/schema.ts';
import type { QuoteSnapshot } from '../market/types.ts';

/** A live view fails on a quote without a row, so a symbol gets an empty one before it is watched. */
export const addQuoteRows = async (ids: string[]): Promise<void> => {
  if (ids.length > 0) {
    await db
      .insert(quote)
      .values(ids.map((id) => ({ id })))
      .onConflictDoNothing();
  }
};

/** Stores the quotes that moved and returns their ids. */
export const saveQuotes = async (quotes: QuoteSnapshot[]): Promise<string[]> => {
  if (quotes.length === 0) {
    return [];
  }
  const moved = await db
    .insert(quote)
    .values(quotes)
    .onConflictDoUpdate({
      set: {
        change: sql`excluded.change`,
        changePercent: sql`excluded.change_percent`,
        high: sql`excluded.high`,
        isMarketClosed: sql`excluded.is_market_closed`,
        last: sql`excluded.last`,
        low: sql`excluded.low`,
        open: sql`excluded.open`,
        prevClose: sql`excluded.prev_close`,
        time: sql`excluded.time`,
        volume: sql`excluded.volume`,
      },
      setWhere: sql`(${quote.last}, ${quote.change}, ${quote.volume}, ${quote.isMarketClosed}, ${quote.time}) is distinct from (excluded.last, excluded.change, excluded.volume, excluded.is_market_closed, excluded.time)`,
      target: quote.id,
    })
    .returning({ id: quote.id });
  return moved.map(({ id }) => id);
};
