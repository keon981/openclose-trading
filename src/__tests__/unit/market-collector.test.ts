import { beforeEach, expect, it, vi } from 'vite-plus/test';
import type { ScreeningReason, ScreeningStatus } from '../../rpc/screening-status.ts';
import type { EmptyDays } from '../../server/collection/exchange-jobs.ts';
import type { CollectionJob } from '../../server/collection/jobs.ts';

interface Context {
  setAlarm: (time: number) => Promise<void>;
  state: { days?: number; failure: null; restUntil: Record<string, number>; run: object | null };
  storage: { getAlarm: () => Promise<number | null> };
}

interface Collector {
  alarm: (context: Context) => Promise<void>;
  methods: {
    getStatus: (context: Context) => Promise<ScreeningStatus>;
    start: (context: Context, reason: ScreeningReason, days?: number) => Promise<ScreeningStatus>;
  };
}

const { findExchangeJobs, refreshMetrics, trimReports } = vi.hoisted(() => ({
  findExchangeJobs:
    vi.fn<
      (
        exchange: string,
        since: number,
        options: { days: number; emptyDays: EmptyDays },
      ) => Promise<CollectionJob[]>
    >(),
  refreshMetrics: vi.fn<(days: number) => Promise<void>>(),
  trimReports: vi.fn<(days: number) => Promise<void>>(),
}));
vi.mock('void/durable', () => ({ defineDurableState: (options: unknown) => options }));
vi.mock('../../server/collection/exchange-jobs.ts', () => ({ findExchangeJobs }));
vi.mock('../../server/collection/fundamental-jobs.ts', () => ({
  findFundamentalJobs: async () => [],
  findHolderJobs: async () => [],
}));
vi.mock('../../server/collection/screening-jobs.ts', () => ({
  hasMetrics: async () => true,
  refreshMetrics,
  trimReports,
}));

const { MarketCollector } = await import('../../../durable-objects/market-collector.ts');
const { alarm, methods } = MarketCollector as unknown as Collector;

const NOW = Date.parse('2026-12-24T10:00:00Z');

const createContext = () => {
  let due: number | null = null;
  return {
    loseAlarm: () => {
      due = null;
    },
    setAlarm: vi.fn<Context['setAlarm']>(async (time) => {
      due = time;
    }),
    state: { failure: null, restUntil: {}, run: null } as Context['state'],
    storage: { getAlarm: async () => due },
  };
};

/** What the exchange owes, which its jobs change as they run. */
let owed: string[];
const oweJobs = (run: (key: string) => boolean) =>
  findExchangeJobs.mockImplementation(async (exchange) =>
    exchange === 'twse' ? owed.map((key) => ({ key, run: async () => run(key) })) : [],
  );

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  findExchangeJobs.mockReset();
  refreshMetrics.mockReset().mockResolvedValue();
  trimReports.mockReset().mockResolvedValue();
  owed = ['a', 'b'];
  oweJobs((key) => {
    owed = owed.filter((other) => other !== key);
    return true;
  });
});

it('should set the alarm again of a run that lost it, and leave one that has it alone', async () => {
  const context = createContext();
  await methods.start(context, 'button');
  await methods.start(context, 'open');
  expect(context.setAlarm).toHaveBeenCalledTimes(1);
  context.loseAlarm();
  const status = await methods.start(context, 'open');
  expect(context.setAlarm.mock.calls).toEqual([[NOW], [NOW]]);
  expect(status.isRunning).toBe(true);
});

it('should never count down when a run comes to owe more', async () => {
  const context = createContext();
  expect(await methods.start(context, 'button')).toMatchObject({ done: 0, total: 2 });
  await alarm(context);
  expect(await methods.getStatus(context)).toMatchObject({ done: 1, total: 2 });
  owed.push('c', 'd');
  expect(await methods.getStatus(context)).toMatchObject({ done: 1, total: 4 });
});

it('should not count a report that is not out yet', async () => {
  const context = createContext();
  oweJobs(() => false);
  await methods.start(context, 'button');
  await alarm(context);
  expect(await methods.getStatus(context)).toMatchObject({ done: 0, total: 1 });
});

it('should keep to the days the user chose, and to 250 before that', async () => {
  const context = createContext();
  owed = [];
  expect(await methods.getStatus(context)).toMatchObject({ days: 250 });
  await methods.start(context, 'button', 400);
  await alarm(context);
  expect(await methods.start(context, 'refetch')).toMatchObject({ days: 400, isRunning: true });
  expect(findExchangeJobs).toHaveBeenLastCalledWith('twse', NOW, { days: 400, emptyDays: {} });
  expect(refreshMetrics).toHaveBeenCalledWith(400);
  expect(trimReports).toHaveBeenCalledWith(400);
});

it('should not change the days of a run that goes on', async () => {
  const context = createContext();
  await methods.start(context, 'button', 400);
  expect(await methods.start(context, 'button', 100)).toMatchObject({ days: 400 });
});

it('should have an exchange go on when the other one finds out a holiday after it was done', async () => {
  const context = createContext();
  const owedBy: Record<string, string[]> = { tpex: ['a', 'b'], twse: ['a'] };
  const asked: string[] = [];
  findExchangeJobs.mockImplementation(async (exchange) =>
    owedBy[exchange].map((key) => ({
      key,
      run: async () => {
        asked.push(`${exchange}|${key}`);
        owedBy[exchange] = owedBy[exchange].filter((other) => other !== key);
        if (exchange === 'tpex' && key === 'b') {
          owedBy.twse.push('further back');
        }
        return true;
      },
    })),
  );
  await methods.start(context, 'button');
  for (let round = 0; context.state.run && round < 20; round += 1) {
    await alarm(context);
    vi.advanceTimersByTime(3000);
  }
  expect(context.state.run).toBeNull();
  expect(asked).toContain('twse|further back');
  expect(refreshMetrics).toHaveBeenCalledTimes(1);
});

it('should keep what an exchange was seen to lack from one run to the next', async () => {
  const context = createContext();
  owed = [];
  findExchangeJobs.mockImplementation(async (exchange, _since, { emptyDays }) => {
    if (exchange === 'twse') {
      emptyDays['2026-12-22'] = ['twse'];
    }
    return [];
  });
  await methods.start(context, 'button');
  await alarm(context);
  expect(context.state).toMatchObject({ emptyDays: { '2026-12-22': ['twse'] }, run: null });
});
