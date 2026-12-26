import { defineHandler } from 'void';
import { z } from 'zod';
import type { HolderDistribution } from '../../src/market/fundamentals.ts';
import type { Envelope } from '../../src/rpc/envelope.ts';
import { answerFor } from '../../src/server/answer-for.ts';
import { loadHolderWeeks } from '../../src/server/chips.ts';

export const GET = defineHandler.withValidator({
  query: z.object({ symbol: z.string().min(1) }),
})((_context, { query: { symbol } }): Promise<Envelope<HolderDistribution[]>> =>
  answerFor(symbol, loadHolderWeeks, `${symbol} 的股權分散抓取失敗`),
);
