import { defineHandler } from 'void';
import { z } from 'zod';
import type { PositionDay } from '../../src/market/derivatives.ts';
import { succeed, type Envelope } from '../../src/rpc/envelope.ts';
import { loadPositionDays } from '../../src/server/derivatives.ts';

export const GET = defineHandler.withValidator({
  query: z.object({ product: z.string().min(1) }),
})(async (_context, { query: { product } }): Promise<Envelope<PositionDay[]>> =>
  succeed(await loadPositionDays(product)),
);
