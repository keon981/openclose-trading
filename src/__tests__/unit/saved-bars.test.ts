import { expect, it, vi } from 'vite-plus/test';

const conditions = vi.hoisted(() => [] as unknown[]);
vi.mock('void/db', () => ({
  and: () => undefined,
  db: {
    select: () => ({
      from: () => ({ where: () => ({ orderBy: () => ({ limit: async () => [] }) }) }),
    }),
  },
  desc: () => undefined,
  eq: () => undefined,
  lte: (_column: unknown, date: string) => conditions.push(date),
  max: () => undefined,
  sql: () => undefined,
}));

const { readSavedBars } = await import('../../server/saved-bars.ts');

it.each([
  ['2026-12-24T00:00:00Z', '2026-12-23'],
  ['2026-12-24T00:00:00.001Z', '2026-12-24'],
  ['2026-12-24T05:30:00Z', '2026-12-24'],
])('should read the bars before %s up to %s', async (before, newest) => {
  conditions.length = 0;
  await readSavedBars(
    { isAdjusted: false, symbol: '2330' },
    { before: Date.parse(before), countBack: 10 },
  );
  expect(conditions).toEqual([newest]);
});
