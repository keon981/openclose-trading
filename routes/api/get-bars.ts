import { defineHandler } from 'void';
import { z } from 'zod';
import { TIMEFRAMES, type SourcedBars } from '../../src/market/types.ts';
import { fail, succeed, type Envelope } from '../../src/rpc/envelope.ts';
import { loadBars } from '../../src/server/bars.ts';
import { findInstruments } from '../../src/server/instruments.ts';

export const GET = defineHandler.withValidator({
  query: z.object({
    before: z.coerce.number().int().optional(),
    countBack: z.coerce.number().int().min(1).max(5000),
    isAdjusted: z.stringbool().optional(),
    symbol: z.string().min(1),
    timeframe: z.enum(TIMEFRAMES),
  }),
})(async (_context, { query }): Promise<Envelope<SourcedBars>> => {
  const { symbol, ...range } = query;
  try {
    const [instrument] = await findInstruments([symbol]);
    if (!instrument) {
      return fail(`找不到商品 ${symbol}`);
    }
    return succeed(await loadBars({ ...range, instrument }));
  } catch (error) {
    console.error(`Bars of ${symbol} failed:`, error);
    return fail(`${symbol} 的 K 線暫時抓不到，稍後會自動重試`);
  }
});
