import { defineHandler } from 'void';
import { z } from 'zod';
import { succeed, type Envelope } from '../../src/rpc/envelope.ts';
import type { ChartNotes } from '../../src/rpc/personal-data.ts';
import { loadChartNotes } from '../../src/server/personal-data.ts';

export const GET = defineHandler.withValidator({
  query: z.object({ symbol: z.string().min(1) }),
})(async (_context, { query }): Promise<Envelope<ChartNotes>> =>
  succeed(await loadChartNotes(query.symbol)),
);
