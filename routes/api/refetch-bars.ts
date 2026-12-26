import { defineHandler } from 'void';
import { z } from 'zod';
import { paysDividends } from '../../src/market/dividends.ts';
import { FinMindLimitError } from '../../src/market/finmind.ts';
import { fail, succeed, type Envelope } from '../../src/rpc/envelope.ts';
import { refetchDailyBars } from '../../src/server/daily-bars.ts';
import { findInstruments } from '../../src/server/instruments.ts';

/** Gets the whole history of a Taiwan stock again. What was saved stays when that fails. */
export const POST = defineHandler.withValidator({
  body: z.object({ isAdjusted: z.boolean(), symbol: z.string().min(1) }),
})(async (_context, { body }): Promise<Envelope<null>> => {
  const { isAdjusted, symbol } = body;
  try {
    const [instrument] = await findInstruments([symbol]);
    if (instrument?.market !== 'tw') {
      return fail(`${symbol} 不是台股，不用重新抓取`);
    }
    await refetchDailyBars(instrument, isAdjusted && paysDividends(instrument));
    return succeed(null);
  } catch (error) {
    if (error instanceof FinMindLimitError) {
      return fail('FinMind 已達額度上限，保留原本的資料，請稍後再試');
    }
    console.error(`Getting ${symbol} again failed:`, error);
    return fail(`${symbol} 重新抓取失敗，保留原本的資料`);
  }
});
