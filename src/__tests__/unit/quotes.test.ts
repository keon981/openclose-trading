import { PgDialect } from 'drizzle-orm/pg-core';
import { sql as drizzleSql, type SQL } from 'drizzle-orm';
import { expect, it, vi } from 'vite-plus/test';

const updates = vi.hoisted(() => [] as { setWhere: SQL }[]);
vi.mock('void/db', async () => ({
  db: {
    insert: () => ({
      values: () => ({
        onConflictDoUpdate: (update: { setWhere: SQL }) => {
          updates.push(update);
          return { returning: async () => [] };
        },
      }),
    }),
  },
  sql: drizzleSql,
}));

const { saveQuotes } = await import('../../server/quotes.ts');

it('should store a quote of which only the time moved', async () => {
  await saveQuotes([
    {
      change: 0,
      changePercent: 0,
      high: 1,
      id: '2330',
      isMarketClosed: true,
      last: 1,
      low: 1,
      open: 1,
      prevClose: 1,
      time: 1,
      volume: 1,
    },
  ]);
  const { sql } = new PgDialect().sqlToQuery(updates[0].setWhere);
  const [stored, incoming] = sql.split('is distinct from');
  expect(stored).toContain('"time"');
  expect(incoming).toContain('excluded.time');
});
