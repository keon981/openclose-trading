import { defineHandler } from 'void';
import { z } from 'zod';
import type { Envelope } from '../../src/rpc/envelope.ts';
import { answerFor } from '../../src/server/answer-for.ts';
import { refetchChips } from '../../src/server/chips.ts';

/** Gets the chips of a Taiwan stock again. What was saved stays when that fails. */
export const POST = defineHandler.withValidator({
  body: z.object({ symbol: z.string().min(1) }),
})((_context, { body: { symbol } }): Promise<Envelope<null>> =>
  answerFor(
    symbol,
    async (instrument) => {
      await refetchChips(instrument);
      return null;
    },
    `${symbol} 的籌碼重新抓取失敗，保留原本的資料`,
  ),
);
