import { defineHandler } from 'void';
import { z } from 'zod';
import { OPTION_PRODUCT, type PositionDay } from '../../src/market/derivatives.ts';
import { FUTURES_PRODUCT_CODES } from '../../src/market/taiwan-futures.ts';
import { succeed, type Envelope } from '../../src/rpc/envelope.ts';
import type { ReportAnswer } from '../../src/rpc/report.ts';
import { loadPositionDays } from '../../src/server/derivatives.ts';

export const GET = defineHandler.withValidator({
  query: z.object({ product: z.enum([...FUTURES_PRODUCT_CODES, OPTION_PRODUCT]) }),
})(async (_context, { query: { product } }): Promise<Envelope<ReportAnswer<PositionDay>>> =>
  succeed(await loadPositionDays(product)),
);
