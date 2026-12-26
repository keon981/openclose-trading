import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { EmptyDays } from '../../server/collection/exchange-jobs.ts';
import type { CollectionMark } from '../../server/collection/jobs.ts';

const { fetchPrices, marked, queryRows } = vi.hoisted(() => ({
  fetchPrices: vi.fn<(exchange: string, date: string) => Promise<object[]>>(),
  marked: [] as CollectionMark[],
  queryRows: vi.fn<() => Promise<object[]>>(),
}));
vi.mock('void/db', () => ({
  db: { transaction: (run: (transaction: object) => unknown) => run({}) },
  sql: Object.assign(() => undefined, { param: () => undefined }),
}));
vi.mock('../../market/daily-reports.ts', () => ({ fetchPrices }));
vi.mock('../../server/query.ts', () => ({ queryRows }));
vi.mock('../../server/collection/jobs.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  markCollected: async (_transaction: object, marks: CollectionMark[]) => {
    marked.push(...marks);
  },
  saveReport: async (mark: CollectionMark) => {
    marked.push(mark);
  },
}));

const { findExchangeJobs } = await import('../../server/collection/exchange-jobs.ts');

/** Thursday, before the margin trading is out but after the rest. */
const NOW = Date.parse('2026-12-24T17:00:00+08:00');
const EARLIER = NOW - 60_000;

const createReport = (kind: string, date: string, rowCount = 1000) => ({
  collectedAt: EARLIER,
  date,
  report: `twse-${kind}`,
  rowCount,
});

const findKeys = async (since: number): Promise<string[]> =>
  (await findExchangeJobs('twse', since, { days: 60, emptyDays: {} })).map(({ key }) => key);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  marked.length = 0;
  queryRows.mockReset().mockResolvedValue([]);
  fetchPrices.mockReset().mockResolvedValue([]);
});

describe('findExchangeJobs', () => {
  it('should ask for as many days of prices as it is told', async () => {
    const count = async (days: number) =>
      (await findExchangeJobs('twse', 0, { days, emptyDays: {} })).filter(({ key }) =>
        key.startsWith('price'),
      ).length;
    expect([await count(60), await count(300)]).toEqual([60, 300]);
  });

  it('should ask again for the newest report of each kind, though they are of other days', async () => {
    queryRows.mockResolvedValue([
      createReport('price', '2026-12-24'),
      createReport('institution', '2026-12-24'),
      createReport('margin', '2026-12-23'),
      createReport('institution', '2026-12-23'),
      createReport('price', '2026-12-23'),
    ]);
    const again = ['price|2026-12-24', 'institution|2026-12-24', 'margin|2026-12-23'];
    const known = await findKeys(0);
    expect(known.filter((key) => again.includes(key))).toEqual([]);
    expect((await findKeys(NOW)).filter((key) => !known.includes(key))).toEqual(again);
  });
});

describe('a past day without prices', () => {
  const DATE = '2026-12-22';
  const HOLIDAY = ['twse', 'tpex'].flatMap((exchange) =>
    ['price', 'institution', 'margin'].map((kind) => `${exchange}-${kind}`),
  );

  const runDay = async (exchange: 'tpex' | 'twse', emptyDays: EmptyDays, date = DATE) => {
    const jobs = await findExchangeJobs(exchange, 0, { days: 60, emptyDays });
    return jobs.find(({ key }) => key === `price|${date}`)?.run();
  };

  it('should not be a holiday for one exchange alone, and be noted', async () => {
    const emptyDays: EmptyDays = {};
    expect(await runDay('twse', emptyDays)).toBe(false);
    expect(await runDay('twse', emptyDays)).toBe(false);
    expect(emptyDays).toEqual({ [DATE]: ['twse'] });
    expect(marked).toEqual([]);
  });

  it.each([
    ['twse', 'tpex'],
    ['tpex', 'twse'],
  ] as const)(
    'should be a holiday of both once %s and then %s have none',
    async (first, second) => {
      const emptyDays: EmptyDays = {};
      await runDay(first, emptyDays);
      expect(await runDay(second, emptyDays)).toBe(true);
      expect(marked.map(({ report }) => report).toSorted()).toEqual(HOLIDAY.toSorted());
      expect(marked.every(({ date, rowCount }) => date === DATE && rowCount === 0)).toBe(true);
      expect(emptyDays).toEqual({});
      // Neither was asked for the prices of the other.
      expect(fetchPrices.mock.calls).toEqual([
        [first, DATE],
        [second, DATE],
      ]);
    },
  );

  it.each(['tpex-price', 'tpex-institution', 'twse-margin'])(
    'should not be a holiday when there is a %s report',
    async (report) => {
      const emptyDays: EmptyDays = { [DATE]: ['tpex'] };
      queryRows.mockResolvedValueOnce([]).mockResolvedValueOnce([{ report, rowCount: 900 }]);
      expect(await runDay('twse', emptyDays)).toBe(false);
      expect(marked).toEqual([]);
    },
  );

  it('should be one when the other exchange is known to have been closed', async () => {
    queryRows
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ report: 'tpex-price', rowCount: 0 }]);
    expect(await runDay('twse', {})).toBe(true);
  });

  it('should be forgotten once its prices come in', async () => {
    const emptyDays: EmptyDays = { [DATE]: ['twse'] };
    fetchPrices.mockResolvedValueOnce([{}]);
    expect(await runDay('twse', emptyDays)).toBe(true);
    expect(await runDay('tpex', emptyDays)).toBe(false);
    expect(marked.map(({ report, rowCount }) => [report, rowCount])).toEqual([['twse-price', 1]]);
  });

  it('should never be today', async () => {
    const emptyDays: EmptyDays = {};
    expect(await runDay('twse', emptyDays, '2026-12-24')).toBe(false);
    expect(emptyDays).toEqual({});
  });
});
