import { fetchBinanceBars } from '../market/binance.ts';
import type { Bar, BarsQuery } from '../market/types.ts';
import { createYahooClient, fetchYahooBars } from '../market/yahoo.ts';

interface CacheEntry {
  bars: Bar[];
  expiresAt: number;
}

/** The newest bars keep moving; older pages do not. */
const LATEST_TTL = 3000;
const HISTORY_TTL = 10 * 60_000;
const MAX_ENTRIES = 200;

const cache = new Map<string, CacheEntry>();

const remember = (key: string, bars: Bar[], ttl: number): void => {
  const now = Date.now();
  for (const [stale, { expiresAt }] of cache) {
    if (expiresAt <= now) {
      cache.delete(stale);
    }
  }
  if (cache.size >= MAX_ENTRIES) {
    const [oldest] = cache.keys();
    cache.delete(oldest);
  }
  cache.set(key, { bars, expiresAt: now + ttl });
};

export const loadBars = async (query: BarsQuery): Promise<Bar[]> => {
  const { before, countBack, instrument, timeframe } = query;
  const key = [instrument.id, timeframe, countBack, before ?? 'latest'].join('|');
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.bars;
  }
  const bars =
    instrument.market === 'crypto'
      ? await fetchBinanceBars(query)
      : await fetchYahooBars(createYahooClient(), query);
  remember(key, bars, before === undefined ? LATEST_TTL : HISTORY_TTL);
  return bars;
};
