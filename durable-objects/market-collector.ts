import { defineDurableState } from 'void/durable';
import {
  PRICE_DAYS,
  type ScreeningReason,
  type ScreeningStatus,
} from '../src/rpc/screening-status.ts';
import { findExchangeJobs, type EmptyDays } from '../src/server/collection/exchange-jobs.ts';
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
  /** How many reports came in. A state kept from before it was counted lacks it. */
  done?: number;
  lanes: Record<LaneName, LaneState>;
  /** What was collected of the newest day before then is asked for again. */
  since: number;
}

interface CollectorState {
  /** How many trading days of prices the user wants kept, if not as many as usual. */
  days?: number;
  /** A state kept from before these were noted lacks them. */
  emptyDays?: EmptyDays;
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

const getDays = ({ days = PRICE_DAYS.usual }: CollectorState): number => days;

const findTaiwanJobs = async (
  exchange: 'tpex' | 'twse',
  since: number,
  state: CollectorState,
): Promise<CollectionJob[]> => {
  const emptyDays = (state.emptyDays ??= {});
  const jobs = await Promise.all([
    findFundamentalJobs(exchange, since),
    findExchangeJobs(exchange, since, { days: getDays(state), emptyDays }),
  ]);
  return jobs.flat();
};

/** One lane for each source, all running side by side, and what each still owes, in order. */
const LANES = {
  tdcc: { find: findHolderJobs, name: '集保結算所' },
  tpex: {
    find: (since: number, state: CollectorState) => findTaiwanJobs('tpex', since, state),
    name: '櫃買中心',
  },
  twse: {
    find: (since: number, state: CollectorState) => findTaiwanJobs('twse', since, state),
    name: '證交所',
  },
};

type LaneName = keyof typeof LANES;

const LANE_NAMES = Object.keys(LANES) as LaneName[];

const START: CollectorState = { failure: null, restUntil: {}, run: null };

const createLane = (): LaneState => ({ failures: 0, isOver: false, nextRunAt: 0 });

const describeJob = (name: LaneName, { key }: CollectionJob): string => `${name}|${key}`;

const findPending = async (
  name: LaneName,
  since: number,
  state: CollectorState,
): Promise<CollectionJob[]> =>
  (await LANES[name].find(since, state)).filter(
    (job) => (state.restUntil[describeJob(name, job)] ?? 0) <= Date.now(),
  );

const countPending = async (since: number, state: CollectorState): Promise<number> => {
  const jobs = await Promise.all(LANE_NAMES.map((name) => findPending(name, since, state)));
  return jobs.flat().length;
};

/**
 * How far a run is. What it owes changes on the way, as a holiday has it reach a day further back,
 * so what came in is counted by itself and never goes down.
 */
const describeRun = async (state: CollectorState): Promise<ScreeningStatus> => {
  const { failure, run } = state;
  const days = getDays(state);
  if (!run) {
    return { days, done: 0, failure, isRunning: false, total: 0 };
  }
  const { done = 0, since } = run;
  return { days, done, failure, isRunning: true, total: done + (await countPending(since, state)) };
};

/** Runs the next job of a lane. */
const runLane = async (name: LaneName, run: Run, state: CollectorState): Promise<void> => {
  const lane = run.lanes[name];
  try {
    const [job] = (await findPending(name, run.since, state)) as (CollectionJob | undefined)[];
    if (!job) {
      lane.isOver = true;
      return;
    }
    const isIn = await job.run();
    if (isIn) {
      run.done = (run.done ?? 0) + 1;
    }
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

/**
 * Has the lanes that were done go on if they owe something after all: a holiday that one of them
 * found out has the other reach a day further back.
 */
const reopenLanes = async ({ lanes, since }: Run, state: CollectorState): Promise<void> => {
  await Promise.all(
    LANE_NAMES.filter((name) => lanes[name].failures < MOST_FAILURES).map(async (name) => {
      lanes[name].isOver = (await findPending(name, since, state)).length === 0;
    }),
  );
};

/** Works the metrics out of what is in, and says what went wrong on the way. */
const finish = async ({ lanes }: Run, days: number): Promise<string | null> => {
  const failed = LANE_NAMES.filter((name) => lanes[name].failures === MOST_FAILURES);
  try {
    await refreshMetrics(days);
    await trimReports(days);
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
    if (Object.values(run.lanes).every(({ isOver }) => isOver)) {
      await reopenLanes(run, state);
    }
    const active = Object.values(run.lanes).filter(({ isOver }) => !isOver);
    if (active.length > 0) {
      await context.setAlarm(Math.min(...active.map(({ nextRunAt }) => nextRunAt)));
      return;
    }
    state.failure = await finish(run, getDays(state));
    state.run = null;
  },
  initialState: START,
  methods: {
    getStatus: ({ state }) => describeRun(state),
    /** Starts a run, keeping the prices of `days` trading days from then on if there are any given. */
    async start(context, reason: ScreeningReason, days?: number) {
      const { state } = context;
      const now = Date.now();
      if (state.run) {
        // A run whose alarm got lost would never go on, nor let another one start.
        if ((await context.storage.getAlarm()) === null) {
          await context.setAlarm(now);
        }
        return describeRun(state);
      }
      if (reason === 'open' && !(await hasMetrics())) {
        return describeRun(state);
      }
      state.days = days ?? state.days;
      state.restUntil =
        reason === 'open'
          ? Object.fromEntries(Object.entries(state.restUntil).filter(([, until]) => until > now))
          : {};
      const since = reason === 'refetch' ? now : 0;
      if (reason !== 'open' || (await countPending(since, state)) > 0) {
        const lanes = { tdcc: createLane(), tpex: createLane(), twse: createLane() };
        state.failure = null;
        state.run = { done: 0, lanes, since };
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
