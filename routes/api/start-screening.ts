import { defineHandler } from 'void';
import { z } from 'zod';
import { MarketCollector } from '../../durable-objects/market-collector.ts';
import { succeed, type Envelope } from '../../src/rpc/envelope.ts';
import {
  PRICE_DAYS,
  SCREENING_REASONS,
  type ScreeningStatus,
} from '../../src/rpc/screening-status.ts';

/** Gets the reports the screener lacks. Opening it does nothing before the user first asked. */
export const POST = defineHandler.withValidator({
  body: z.object({
    days: z.number().int().min(PRICE_DAYS.least).max(PRICE_DAYS.most).optional(),
    reason: z.enum(SCREENING_REASONS),
  }),
})(async (_context, { body: { days, reason } }): Promise<Envelope<ScreeningStatus>> =>
  succeed(await MarketCollector.get('main').start(reason, days)),
);
