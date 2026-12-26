import { and, db, eq, inArray, notInArray, sql } from 'void/db';
import { instrument } from '../../db/schema.ts';
import { fetchBinanceInstruments } from '../market/binance.ts';
import { fetchTaiwanInstruments, fetchUsBenchmarks, TAIEX, TPEX_INDEX } from '../market/catalog.ts';
import { TAIWAN_FUTURES } from '../market/taiwan-futures.ts';
import type { Instrument } from '../market/types.ts';
import type { YahooClient } from '../market/yahoo.ts';

export const readInstruments = async (ids: string[]): Promise<Instrument[]> =>
  ids.length > 0 ? db.select().from(instrument).where(inArray(instrument.id, ids)) : [];

/** The symbols that this version knows by itself. */
const BUILT_IN = [TAIEX, TPEX_INDEX, ...TAIWAN_FUTURES].map(({ id }) => id);

/** Whether the lists were stored, by this version: an older one lacks some of its symbols. */
export const hasInstruments = async (): Promise<boolean> =>
  (await readInstruments(BUILT_IN)).length === BUILT_IN.length;

export const saveInstruments = async (instruments: Instrument[]): Promise<void> => {
  await db
    .insert(instrument)
    .values(instruments)
    .onConflictDoUpdate({
      set: {
        currency: sql`excluded.currency`,
        delayMinutes: sql`excluded.delay_minutes`,
        exchange: sql`excluded.exchange`,
        minTick: sql`excluded.min_tick`,
        name: sql`excluded.name`,
        sourceSymbol: sql`excluded.source_symbol`,
        timeZone: sql`excluded.time_zone`,
        type: sql`excluded.type`,
      },
      target: instrument.id,
    });
};

/** Stores a market's list as it is now: a symbol it no longer holds goes. */
const replaceInstruments = async (
  market: 'crypto' | 'tw',
  instruments: Instrument[],
): Promise<void> => {
  if (instruments.length === 0) {
    throw new Error(`The ${market} symbol list came back empty`);
  }
  await saveInstruments(instruments);
  const ids = instruments.map(({ id }) => id);
  await db
    .delete(instrument)
    .where(and(eq(instrument.market, market), notInArray(instrument.id, ids)));
};

/** Refreshes every symbol list. A list whose source fails stays as it was, and the answer is false. */
export const syncCatalog = async (client: YahooClient): Promise<boolean> => {
  const results = await Promise.allSettled([
    fetchTaiwanInstruments().then((list) => replaceInstruments('tw', list)),
    fetchBinanceInstruments().then((list) => replaceInstruments('crypto', list)),
    fetchUsBenchmarks(client).then(saveInstruments),
    saveInstruments(TAIWAN_FUTURES),
  ]);
  for (const result of results) {
    if (result.status === 'rejected') {
      console.error('A symbol list could not be refreshed:', result.reason);
    }
  }
  return results.every(({ status }) => status === 'fulfilled');
};
