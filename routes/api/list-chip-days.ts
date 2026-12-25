import { defineHandler } from 'void';
import { z } from 'zod';
import type { ChipDay } from '../../src/market/chips.ts';
import { fail, succeed, type Envelope } from '../../src/rpc/envelope.ts';
import { loadChipDays } from '../../src/server/chips.ts';

export const GET = defineHandler.withValidator({
  query: z.object({ symbol: z.string().min(1) }),
})(async (_context, { query: { symbol } }): Promise<Envelope<ChipDay[]>> => {
  try {
    return succeed(await loadChipDays(symbol));
  } catch (error) {
    console.error(`Chips of ${symbol} failed:`, error);
    return fail(`${symbol} 的籌碼資料讀取失敗`);
  }
});
