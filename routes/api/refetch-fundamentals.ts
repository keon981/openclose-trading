import { defineHandler } from 'void';
import { z } from 'zod';
import type { Envelope } from '../../src/rpc/envelope.ts';
import { FUNDAMENTAL_KINDS } from '../../src/rpc/report.ts';
import { answerFor } from '../../src/server/answer-for.ts';
import { refetchFundamentals } from '../../src/server/fundamentals.ts';

/** Gets one of the reports on a Taiwan stock again. What was saved stays when that fails. */
export const POST = defineHandler.withValidator({
  body: z.object({ kind: z.enum(FUNDAMENTAL_KINDS), symbol: z.string().min(1) }),
})((_context, { body: { kind, symbol } }): Promise<Envelope<null>> =>
  answerFor(
    symbol,
    async (instrument) => {
      await refetchFundamentals(instrument, kind);
      return null;
    },
    `${symbol} 重新抓取失敗，保留原本的資料`,
  ),
);
