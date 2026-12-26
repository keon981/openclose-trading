import { paysDividends } from '../market/dividends.ts';
import type { DividendEvent, MarketEvent } from '../market/events.ts';
import { readTaiwanDividends, replaceDividends } from '../market/taiwan-dividends.ts';
import type { Instrument } from '../market/types.ts';
import { fetchYahooEvents } from '../market/yahoo-events.ts';
import { createYahooClient } from '../market/yahoo.ts';
import { createCache } from './cache.ts';
import { loadDividendRows } from './fundamentals.ts';

const EVENTS_TTL = 6 * 60 * 60_000;

const rememberEvents = createCache<MarketEvent[]>(200);

/** The official dividends; null when they are out of reach, and those of Yahoo stay. */
const loadTaiwanDividends = async (instrument: Instrument): Promise<DividendEvent[] | null> => {
  try {
    return readTaiwanDividends((await loadDividendRows(instrument)).rows);
  } catch (error) {
    console.error(`The official dividends of ${instrument.id} failed:`, error);
    return null;
  }
};

/** The dividends, splits and earnings reports of an instrument, past and announced, oldest first. */
export const loadEvents = async (instrument: Instrument): Promise<MarketEvent[]> => {
  if (!paysDividends(instrument)) {
    return [];
  }
  const { id, market } = instrument;
  const [known, dividends] = await Promise.all([
    rememberEvents(id, EVENTS_TTL, () => fetchYahooEvents(createYahooClient(), instrument)),
    market === 'tw' ? loadTaiwanDividends(instrument) : null,
  ]);
  return dividends ? replaceDividends(known, dividends) : known;
};
