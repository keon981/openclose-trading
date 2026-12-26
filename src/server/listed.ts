import { db, notExists, sql } from 'void/db';
import { savedReport, savedSeries, watchlist } from '../../db/schema.ts';

/** Whether a symbol is on any watchlist: only what belongs to those is saved. */
export const isListed = async (symbol: string): Promise<boolean> => {
  const [list] = await db
    .select({ id: watchlist.id })
    .from(watchlist)
    .where(sql`${symbol} = any(${watchlist.symbols})`)
    .limit(1);
  return list !== undefined;
};

/** Lets go of what was saved of symbols that are on no watchlist any more. */
export const dropUnlisted = async (): Promise<void> => {
  for (const table of [savedSeries, savedReport]) {
    await db.delete(table).where(
      notExists(
        db
          .select({ id: watchlist.id })
          .from(watchlist)
          .where(sql`${table.symbol} = any(${watchlist.symbols})`),
      ),
    );
  }
};
