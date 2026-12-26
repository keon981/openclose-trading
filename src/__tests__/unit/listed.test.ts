import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { savedSeries } from '../../../db/schema.ts';

const { deleted, unlisted, waiting } = vi.hoisted(() => ({
  deleted: [] as unknown[],
  unlisted: { reports: [] as unknown[], series: [] as unknown[] },
  waiting: [] as Promise<unknown>[],
}));
vi.mock('void', () => ({ waitUntil: (work: Promise<unknown>) => waiting.push(work) }));
vi.mock('void/db', () => ({
  and: (...parts: unknown[]) => parts,
  db: {
    delete: (table: unknown) => ({ where: async () => deleted.push(table) }),
    select: () => ({
      from: (table: unknown) => ({
        where: async () => (table === savedSeries ? unlisted.series : unlisted.reports),
      }),
    }),
  },
  eq: () => undefined,
  notExists: () => undefined,
  sql: () => undefined,
}));

const { dropUnlisted } = await import('../../server/listed.ts');
const { takeTurn } = await import('../../server/turns.ts');

beforeEach(() => {
  vi.useFakeTimers();
  deleted.length = 0;
  unlisted.series = [{ isAdjusted: false, symbol: '2330' }];
  unlisted.reports = [];
});

afterEach(() => {
  vi.useRealTimers();
});

it('should keep what moves to another list, which is stored a moment later', async () => {
  await dropUnlisted();
  await vi.advanceTimersByTimeAsync(5000);
  expect(deleted).toEqual([]);
  unlisted.series = [];
  await vi.advanceTimersByTimeAsync(5000);
  await Promise.all(waiting);
  expect(deleted).toEqual([]);
});

it('should wait for its turn before it drops a series', async () => {
  const { promise, resolve } = Promise.withResolvers<void>();
  await dropUnlisted();
  await vi.advanceTimersByTimeAsync(9000);
  const writing = takeTurn('2330|false', () => promise);
  await vi.advanceTimersByTimeAsync(3000);
  expect(deleted).toEqual([]);
  resolve();
  await writing;
  await vi.advanceTimersByTimeAsync(50);
  await Promise.all(waiting);
  expect(deleted).toEqual([savedSeries]);
});
