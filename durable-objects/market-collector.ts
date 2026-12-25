import { defineDurableState } from 'void/durable';
import type { TaiwanExchange } from '../src/market/daily-reports.ts';
import { findJobs, runJob, type ReportJob } from '../src/server/collection.ts';

interface LaneState {
  failures: number;
  nextRunAt: number;
  /** When to ask again for reports that were not out yet. */
  postponed: Record<string, number>;
}

interface CollectorState {
  isRunning: boolean;
  lanes: Record<TaiwanExchange, LaneState>;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** The exchanges block an address that asks too often. */
const PACE = 3 * SECOND;
const IDLE_CHECK = 10 * MINUTE;
const UNPUBLISHED_RETRY = 15 * MINUTE;
const LONGEST_BACKOFF = 30 * MINUTE;
const LANES: TaiwanExchange[] = ['twse', 'tpex'];

const getJobKey = ({ date, kind }: ReportJob): string => `${kind}|${date}`;

const createLane = (): LaneState => ({ failures: 0, nextRunAt: 0, postponed: {} });

/** Runs the next job of a lane and returns when to come back. */
const runLane = async (name: TaiwanExchange, lane: LaneState): Promise<number> => {
  const now = Date.now();
  lane.postponed = Object.fromEntries(
    Object.entries(lane.postponed).filter(([, retryAt]) => retryAt > now),
  );
  try {
    const job = (await findJobs(name)).find((item) => !(getJobKey(item) in lane.postponed));
    if (!job) {
      return now + IDLE_CHECK;
    }
    if (!(await runJob(name, job))) {
      lane.postponed[getJobKey(job)] = now + UNPUBLISHED_RETRY;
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
 * Brings the market data up to date by itself: whatever day or month is missing is asked for, one
 * request at a time per exchange, so a gap left by a computer that slept fills in the same way as
 * the first two years.
 */
export const MarketCollector = defineDurableState({
  async alarm(context) {
    const { lanes } = context.state;
    const now = Date.now();
    await Promise.all(
      LANES.filter((name) => now >= lanes[name].nextRunAt).map(async (name) => {
        lanes[name].nextRunAt = await runLane(name, lanes[name]);
      }),
    );
    await context.setAlarm(Math.min(...LANES.map((name) => lanes[name].nextRunAt)));
  },
  initialState: {
    isRunning: false,
    lanes: { tpex: createLane(), twse: createLane() },
  } as CollectorState,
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
