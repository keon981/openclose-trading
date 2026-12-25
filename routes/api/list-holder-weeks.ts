import { defineHandler } from 'void';
import { z } from 'zod';
import type { HolderDistribution } from '../../src/market/fundamentals.ts';
import { succeed, type Envelope } from '../../src/rpc/envelope.ts';
import { loadHolderWeeks } from '../../src/server/chips.ts';

export const GET = defineHandler.withValidator({
  query: z.object({ symbol: z.string().min(1) }),
})(async (_context, { query: { symbol } }): Promise<Envelope<HolderDistribution[]>> =>
  succeed(await loadHolderWeeks(symbol)),
);
