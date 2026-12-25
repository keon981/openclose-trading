import { sql } from 'void/db';
import { dailyPrice } from '../../db/schema.ts';
import { isIntraday } from '../market/bars.ts';
import { fetchBinanceBars } from '../market/binance.ts';
import { adjustIntradayBars, paysDividends } from '../market/dividends.ts';
import type { Bar, BarsQuery } from '../market/types.ts';
import { createYahooClient, fetchDividendFactors, fetchYahooBars } from '../market/yahoo.ts';
import { createCache } from './cache.ts';
import { loadFuturesBars } from './futures.ts';
import { queryRows } from './query.ts';

/** The newest bars keep moving; older pages do not. */
const LATEST_TTL = 3000;
const HISTORY_TTL = 10 * 60_000;

const rememberBars = createCache<Bar[]>(200);
const rememberFactors = createCache<Map<number, number>>(50);

/** Taiwan's daily prices as its exchanges reported them, for as far back as they are collected. */
const loadOfficialDays = async (symbol: string): Promise<Map<number, Bar>> => {
  const days = await queryRows<Bar>(sql`
    select close, high, low, open, extract(epoch from date)::float8 * 1000 as time, volume
    from ${dailyPrice}
    where symbol = ${symbol} and volume > 0
  `);
  return new Map(days.map((day) => [day.time, day]));
};

const fetchBars = async (query: BarsQuery): Promise<Bar[]> => {
  const { instrument, isAdjusted, timeframe } = query;
  if (instrument.market === 'crypto') {
    return fetchBinanceBars(query);
  }
  if (instrument.market === 'taifex') {
    return loadFuturesBars(query);
  }
  const client = createYahooClient();
  if (!isIntraday(timeframe)) {
    const officialDays =
      instrument.market === 'tw' ? await loadOfficialDays(instrument.id) : undefined;
    return fetchYahooBars(client, { ...query, officialDays });
  }
  if (!isAdjusted) {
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
