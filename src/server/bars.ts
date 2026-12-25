import { fetchBinanceBars } from '../market/binance.ts';
import { adjustIntradayBars, paysDividends } from '../market/dividends.ts';
import type { Bar, BarsQuery } from '../market/types.ts';
import { createYahooClient, fetchDividendFactors, fetchYahooBars } from '../market/yahoo.ts';
import { createCache } from './cache.ts';
import { loadFuturesBars } from './futures.ts';

/** The newest bars keep moving; older pages do not. */
const LATEST_TTL = 3000;
const HISTORY_TTL = 10 * 60_000;

const rememberBars = createCache<Bar[]>(200);
const rememberFactors = createCache<Map<number, number>>(50);

const fetchBars = async (query: BarsQuery): Promise<Bar[]> => {
  const { instrument, isAdjusted, timeframe } = query;
  if (instrument.market === 'crypto') {
    return fetchBinanceBars(query);
  }
  if (instrument.market === 'taifex') {
    return loadFuturesBars(query);
  }
  const client = createYahooClient();
  if (!isAdjusted || timeframe === '1d' || timeframe === '1w' || timeframe === '1M') {
    return fetchYahooBars(client, query);
  }
  const [bars, factors] = await Promise.all([
    fetchYahooBars(client, query),
    rememberFactors(instrument.id, HISTORY_TTL, () => fetchDividendFactors(client, instrument)),
  ]);
  return adjustIntradayBars(bars, factors, instrument);
};

export const loadBars = async (query: BarsQuery): Promise<Bar[]> => {
  const { before, countBack, instrument, timeframe } = query;
  const isAdjusted = query.isAdjusted && paysDividends(instrument);
  const key = [instrument.id, timeframe, countBack, before ?? 'latest', isAdjusted].join('|');
  return rememberBars(key, before === undefined ? LATEST_TTL : HISTORY_TTL, () =>
    fetchBars({ ...query, isAdjusted }),
  );
};
