import { BarRetry } from '../../durable-objects/bar-retry.ts';
import { isIntraday } from '../market/bars.ts';
import { fetchBinanceBars } from '../market/binance.ts';
import { getHistoryBroker } from '../market/brokers.ts';
import { adjustIntradayBars, paysDividends } from '../market/dividends.ts';
import { SourceRefusal } from '../market/source-refusal.ts';
import { readFuturesSource } from '../market/taiwan-futures.ts';
import type { Bar, BarSource, BarsQuery, SourcedBars } from '../market/types.ts';
import { createYahooClient, fetchDividendFactors, fetchYahooBars } from '../market/yahoo.ts';
import { loadBrokerBars } from './broker-bars.ts';
import { createCache } from './cache.ts';
import { catchUpDerivatives } from './collection/derivative-jobs.ts';
import { loadDailyBars } from './daily-bars.ts';
import { loadFuturesBars } from './futures.ts';

/** The newest bars keep moving; older pages do not. */
const LATEST_TTL = 3000;
/** Keeps a chart that is live within the requests a minute left for candles. */
const LATEST_BROKER_TTL = 4000;
const HISTORY_TTL = 10 * 60_000;

const rememberBars = createCache<Bar[]>(200);
const rememberFactors = createCache<Map<number, number>>(50);

const fetchBarsOfYahoo = async (query: BarsQuery): Promise<Bar[]> => {
  const { instrument, isAdjusted, timeframe } = query;
  const client = createYahooClient();
  if (!isAdjusted || !isIntraday(timeframe)) {
    return fetchYahooBars(client, query);
  }
  const [bars, factors] = await Promise.all([
    fetchYahooBars(client, query),
    rememberFactors(instrument.id, HISTORY_TTL, () => fetchDividendFactors(client, instrument)),
  ]);
  return adjustIntradayBars(bars, factors, instrument);
};

const loadTaiwanDays = async (query: BarsQuery): Promise<SourcedBars> => {
  const { instrument, isAdjusted = false } = query;
  const answer = await loadDailyBars({ ...query, isAdjusted });
  if (answer.isStandIn) {
    await BarRetry.get('main').add(instrument.id, isAdjusted);
  }
  return answer;
};

export const loadBars = async (query: BarsQuery): Promise<SourcedBars> => {
  const { before, countBack, instrument, timeframe } = query;
  const { id, market } = instrument;
  // Within the day a Taiwan stock is shown as it traded: no source adjusts those bars.
  const isAdjusted =
    query.isAdjusted && paysDividends(instrument) && !(market === 'tw' && isIntraday(timeframe));
  if (market === 'tw' && timeframe === '1d') {
    return loadTaiwanDays({ ...query, isAdjusted });
  }

  const load = (
    source: BarSource,
    fetchBars: (asked: BarsQuery) => Promise<Bar[]>,
    latestTtl = LATEST_TTL,
  ): Promise<Bar[]> => {
    const key = [source, id, timeframe, countBack, before ?? 'latest', isAdjusted].join('|');
    return rememberBars(key, before === undefined ? latestTtl : HISTORY_TTL, () =>
      fetchBars({ ...query, isAdjusted }),
    );
  };
  switch (market) {
    case 'crypto':
      return { bars: await load('binance', fetchBinanceBars), isStandIn: false, source: 'binance' };
    case 'taifex': {
      const { product } = readFuturesSource(instrument);
      const isLimited = await catchUpDerivatives(`futures-${product}`);
      return {
        bars: await load('finmind', loadFuturesBars),
        isLimited,
        isStandIn: false,
        source: 'finmind',
      };
    }
    case 'tw': {
      const broker = getHistoryBroker();
      if (!broker) {
        return { bars: await load('yahoo', fetchBarsOfYahoo), isStandIn: false, source: 'yahoo' };
      }
      if (instrument.type === 'index' && !isIntraday(timeframe)) {
        // Yahoo's go back further, and are the first choice.
        try {
          return { bars: await load('yahoo', fetchBarsOfYahoo), isStandIn: false, source: 'yahoo' };
        } catch (error) {
          console.error(`Bars of ${id} from Yahoo failed:`, error);
        }
      }
      try {
        const bars = await load(
          broker.id,
          (asked) => loadBrokerBars(broker, asked),
          LATEST_BROKER_TTL,
        );
        return { bars, isStandIn: false, source: broker.id };
      } catch (error) {
        console.error(`Bars of ${id} from ${broker.id} failed:`, error);
        const reason = error instanceof SourceRefusal ? error.reason : `${broker.name}暫時連不上`;
        return {
          bars: await fetchBarsOfYahoo({ ...query, isAdjusted }),
          isStandIn: true,
          reason,
          source: 'yahoo',
        };
      }
    }
    default:
      return { bars: await load('yahoo', fetchBarsOfYahoo), isStandIn: false, source: 'yahoo' };
  }
};
