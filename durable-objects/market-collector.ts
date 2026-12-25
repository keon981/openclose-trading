import { defineDurableState } from 'void/durable';
import {
  findDerivativeListJobs,
  findSeriesJobs,
} from '../src/server/collection/derivative-jobs.ts';
import { findExchangeJobs } from '../src/server/collection/exchange-jobs.ts';
import { findFundamentalJobs, findHolderJobs } from '../src/server/collection/fundamental-jobs.ts';
import type { CollectionJob } from '../src/server/collection/jobs.ts';
import { findScreeningJobs } from '../src/server/collection/screening-jobs.ts';

interface LaneState {
  failures: number;
  nextRunAt: number;
  /** When to ask again for what was not out yet. */
  postponed: Record<string, number>;
}

interface CollectorState {
  isRunning: boolean;
  lanes: Partial<Record<LaneName, LaneState>>;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** The exchanges block an address that asks too often. */
const PACE = 3 * SECOND;
const IDLE_CHECK = 10 * MINUTE;
const UNPUBLISHED_RETRY = 15 * MINUTE;
const LONGEST_BACKOFF = 30 * MINUTE;

const findTaiwanJobs = async (exchange: 'tpex' | 'twse'): Promise<CollectionJob[]> => {
  const jobs = await Promise.all([findFundamentalJobs(exchange), findExchangeJobs(exchange)]);
  return jobs.flat();
};

/** One lane for each source, all running side by side, and what each still owes, in order. */
const LANES = {
  finmind: findSeriesJobs,
  screening: findScreeningJobs,
  taifex: findDerivativeListJobs,
  tdcc: findHolderJobs,
  tpex: () => findTaiwanJobs('tpex'),
  twse: () => findTaiwanJobs('twse'),
};

type LaneName = keyof typeof LANES;

const LANE_NAMES = Object.keys(LANES) as LaneName[];

const createLane = (): LaneState => ({ failures: 0, nextRunAt: 0, postponed: {} });

/** Runs the next job of a lane and returns when to come back. */
const runLane = async (name: LaneName, lane: LaneState): Promise<number> => {
  const now = Date.now();
  lane.postponed = Object.fromEntries(
    Object.entries(lane.postponed).filter(([, retryAt]) => retryAt > now),
  );
  try {
    const job = (await LANES[name]()).find(({ key }) => !(key in lane.postponed));
    if (!job) {
      return now + IDLE_CHECK;
    }
    if (!(await job.run())) {
      lane.postponed[job.key] = now + UNPUBLISHED_RETRY;
    }
    lane.failures = 0;
    return Date.now() + PACE;
  } catch (error) {
    console.error(`Collecting from ${name} failed:`, error);
    lane.failures += 1;
    return Date.now() + Math.min(PACE * 4 ** lane.failures, LONGEST_BACKOFF);
  }
};

/**
 * Brings the market data up to date by itself: whatever is missing is asked for, one request at a
 * time per source, so a gap left by a computer that slept fills in the same way as the first two
 * years.
 */
export const MarketCollector = defineDurableState({
  async alarm(context) {
    const { lanes } = context.state;
    const now = Date.now();
    const runs = await Promise.all(
      LANE_NAMES.map(async (name) => {
        const lane = (lanes[name] ??= createLane());
        if (now >= lane.nextRunAt) {
          lane.nextRunAt = await runLane(name, lane);
        }
        return lane.nextRunAt;
      }),
    );
    await context.setAlarm(Math.min(...runs));
  },
  initialState: { isRunning: false, lanes: {} } as CollectorState,
  methods: {
    /** Starts the collector the first time; from then on it wakes itself. */
    async start(context) {
      if (!context.state.isRunning) {
        context.state.isRunning = true;
        await context.setAlarm(Date.now());
      }
    },
  },
});

export default MarketCollector;
