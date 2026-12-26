import { waitUntil } from 'void';
import { and, db, eq, notExists, sql } from 'void/db';
import { savedReport, savedSeries, watchlist } from '../../db/schema.ts';
import { nameReportTurn, nameSeriesTurn, takeTurn } from './turns.ts';

/** A symbol moved to another list leaves the one before it is stored in the other. */
const MOVE_TIME = 10_000;

/** Whether a symbol is on any watchlist: only what belongs to those is saved. */
export const isListed = async (symbol: string): Promise<boolean> => {
  const [list] = await db
    .select({ id: watchlist.id })
    .from(watchlist)
    .where(sql`${symbol} = any(${watchlist.symbols})`)
    .limit(1);
  return list !== undefined;
};

const isUnlisted = (table: typeof savedReport | typeof savedSeries) =>
  notExists(
    db
      .select({ id: watchlist.id })
      .from(watchlist)
      .where(sql`${table.symbol} = any(${watchlist.symbols})`),
  );

/** Each is dropped in a turn of its own, and only if no list has taken it up by then. */
const dropNow = async (): Promise<void> => {
  const { isAdjusted, symbol } = savedSeries;
  const [series, reports] = await Promise.all([
    db.select({ isAdjusted, symbol }).from(savedSeries).where(isUnlisted(savedSeries)),
    db
      .select({ kind: savedReport.kind, symbol: savedReport.symbol })
      .from(savedReport)
      .where(isUnlisted(savedReport)),
  ]);
  await Promise.all([
    ...series.map((one) =>
      takeTurn(nameSeriesTurn(one), async () => {
        const isOne = and(eq(symbol, one.symbol), eq(isAdjusted, one.isAdjusted));
        await db.delete(savedSeries).where(and(isOne, isUnlisted(savedSeries)));
      }),
    ),
    ...reports.map((one) =>
      takeTurn(nameReportTurn(one), async () => {
        const isOne = and(eq(savedReport.symbol, one.symbol), eq(savedReport.kind, one.kind));
        await db.delete(savedReport).where(and(isOne, isUnlisted(savedReport)));
      }),
    ),
  ]);
};

/**
 * Lets go of what was saved of symbols that are on no watchlist any more, a moment after the
 * answer: the lists are stored one by one.
 */
export const dropUnlisted = async (): Promise<void> => {
  const moved = new Promise((resolve) => {
    setTimeout(resolve, MOVE_TIME);
  });
  waitUntil(moved.then(dropNow));
};
