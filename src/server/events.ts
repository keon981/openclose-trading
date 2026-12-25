import { paysDividends } from '../market/dividends.ts';
import type { MarketEvent } from '../market/events.ts';
import { fetchTaiwanDividends, replaceDividends } from '../market/taiwan-dividends.ts';
import type { Instrument } from '../market/types.ts';
import { fetchYahooEvents } from '../market/yahoo-events.ts';
import { createYahooClient } from '../market/yahoo.ts';
import { createCache } from './cache.ts';

const EVENTS_TTL = 6 * 60 * 60_000;

const rememberEvents = createCache<MarketEvent[]>(200);

const fetchEvents = async (instrument: Instrument): Promise<MarketEvent[]> => {
  const events = fetchYahooEvents(createYahooClient(), instrument);
  if (instrument.market !== 'tw') {
    return events;
  }
  const [known, dividends] = await Promise.all([events, fetchTaiwanDividends(instrument.id)]);
  return replaceDividends(known, dividends);
};

/** The dividends, splits and earnings reports of an instrument, past and announced, oldest first. */
export const loadEvents = async (instrument: Instrument): Promise<MarketEvent[]> =>
  paysDividends(instrument)
    ? rememberEvents(instrument.id, EVENTS_TTL, () => fetchEvents(instrument))
    : [];
