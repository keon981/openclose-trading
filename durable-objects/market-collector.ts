import { defineDurableState } from 'void/durable';
import type { ScreeningReason, ScreeningStatus } from '../src/rpc/screening-status.ts';
import { findExchangeJobs } from '../src/server/collection/exchange-jobs.ts';
import { findFundamentalJobs, findHolderJobs } from '../src/server/collection/fundamental-jobs.ts';
import type { CollectionJob } from '../src/server/collection/jobs.ts';
import {
  hasMetrics,
  refreshMetrics,
  trimReports,
} from '../src/server/collection/screening-jobs.ts';

interface LaneState {
  failures: number;
  isOver: boolean;
  nextRunAt: number;
}

interface Run {
  lanes: Record<LaneName, LaneState>;
  /** What was collected of the newest day before then is asked for again. */
  since: number;
  /** How many reports it set out to get. */
  total: number;
}

interface CollectorState {
  failure: string | null;
  /**
   * When each report may be asked for again. It holds for those that came in as well, so that
   * nothing can have an exchange asked for the same one over and over.
   */
  restUntil: Record<string, number>;
  run: Run | null;
}

const SECOND = 1000;
/** The exchanges block an address that asks too often. */
const PACE = 3 * SECOND;
const REST = 15 * 60 * SECOND;
/** In a row, before a source is given up on. */
const MOST_FAILURES = 4;

const findTaiwanJobs = async (
  exchange: 'tpex' | 'twse',
  since: number,
): Promise<CollectionJob[]> => {
  const jobs = await Promise.all([
    findFundamentalJobs(exchange, since),
    findExchangeJobs(exchange, since),
  ]);
  return jobs.flat();
};

/** One lane for each source, all running side by side, and what each still owes, in order. */
const LANES = {
  tdcc: { find: findHolderJobs, name: '集保結算所' },
  tpex: { find: (since: number) => findTaiwanJobs('tpex', since), name: '櫃買中心' },
  twse: { find: (since: number) => findTaiwanJobs('twse', since), name: '證交所' },
};

type LaneName = keyof typeof LANES;

const LANE_NAMES = Object.keys(LANES) as LaneName[];

const START: CollectorState = { failure: null, restUntil: {}, run: null };

const createLane = (): LaneState => ({ failures: 0, isOver: false, nextRunAt: 0 });

const describeJob = (name: LaneName, { key }: CollectionJob): string => `${name}|${key}`;

const findPending = async (
  name: LaneName,
  since: number,
  { restUntil }: CollectorState,
): Promise<CollectionJob[]> =>
  (await LANES[name].find(since)).filter(
    (job) => (restUntil[describeJob(name, job)] ?? 0) <= Date.now(),
  );

const countPending = async (since: number, state: CollectorState): Promise<number> => {
  const jobs = await Promise.all(LANE_NAMES.map((name) => findPending(name, since, state)));
  return jobs.flat().length;
};

const describeRun = async (state: CollectorState): Promise<ScreeningStatus> => {
  const { failure, run } = state;
  if (!run) {
    return { done: 0, failure, isRunning: false, total: 0 };
  }
  const { since, total } = run;
  const pending = await countPending(since, state);
  return { done: Math.max(total - pending, 0), failure, isRunning: true, total };
};

/** Runs the next job of a lane. */
const runLane = async (
  name: LaneName,
  { lanes, since }: Run,
  state: CollectorState,
): Promise<void> => {
  const lane = lanes[name];
  try {
    const [job] = (await findPending(name, since, state)) as (CollectionJob | undefined)[];
    if (!job) {
      lane.isOver = true;
      return;
    }
    await job.run();
    state.restUntil[describeJob(name, job)] = Date.now() + REST;
    lane.failures = 0;
    lane.nextRunAt = Date.now() + PACE;
  } catch (error) {
    console.error(`Collecting from ${name} failed:`, error);
    lane.failures += 1;
    lane.isOver = lane.failures === MOST_FAILURES;
    lane.nextRunAt = Date.now() + PACE * 4 ** lane.failures;
  }
};

/** Works the metrics out of what is in, and says what went wrong on the way. */
const finish = async ({ lanes }: Run): Promise<string | null> => {
  const failed = LANE_NAMES.filter((name) => lanes[name].failures === MOST_FAILURES);
  try {
    await refreshMetrics();
    await trimReports();
  } catch (error) {
    console.error('The metrics failed:', error);
    return failed.length === 0 ? '選股指標計算失敗' : `${LANES[failed[0]].name}抓取失敗`;
  }
  return failed.length > 0
    ? `${failed.map((name) => LANES[name].name).join('、')}抓取失敗，已抓到的會保留`
    : null;
};

/**
 * Gets the reports of the whole market that the screener is made of, one request at a time per
 * source, and stops once they are in. Only the user starts it the first time; from then on opening
 * the screener has it catch up. A run goes on without the page, and after the server was away.
 */
export const MarketCollector = defineDurableState({
  async alarm(context) {
    const { state } = context;
    const { run } = state;
    if (!run) {
      return;
    }
    const now = Date.now();
    await Promise.all(
      LANE_NAMES.filter((name) => !run.lanes[name].isOver && run.lanes[name].nextRunAt <= now).map(
        (name) => runLane(name, run, state),
      ),
    );
    const active = Object.values(run.lanes).filter(({ isOver }) => !isOver);
    if (active.length > 0) {
      await context.setAlarm(Math.min(...active.map(({ nextRunAt }) => nextRunAt)));
      return;
    }
    state.failure = await finish(run);
    state.run = null;
  },
  initialState: START,
  methods: {
    getStatus: ({ state }) => describeRun(state),
    async start(context, reason: ScreeningReason) {
      const { state } = context;
      if (state.run || (reason === 'open' && !(await hasMetrics()))) {
        return describeRun(state);
      }
      const now = Date.now();
      state.restUntil =
        reason === 'open'
          ? Object.fromEntries(Object.entries(state.restUntil).filter(([, until]) => until > now))
          : {};
      const since = reason === 'refetch' ? now : 0;
      const total = await countPending(since, state);
      if (total > 0 || reason !== 'open') {
        const lanes = { tdcc: createLane(), tpex: createLane(), twse: createLane() };
        state.failure = null;
        state.run = { lanes, since, total };
        await context.setAlarm(now);
      }
      return describeRun(state);
    },
  },
  // It used to run without end, over two years of reports.
  migrations: [{ migrate: () => START, version: 1 }],
  version: 1,
});

export default MarketCollector;
