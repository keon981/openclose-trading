import { defineHandler } from 'void';
import { z } from 'zod';
import type { ChipDay } from '../../src/market/chips.ts';
import type { Envelope } from '../../src/rpc/envelope.ts';
import type { ReportAnswer } from '../../src/rpc/report.ts';
import { answerFor } from '../../src/server/answer-for.ts';
import { loadChipDays } from '../../src/server/chips.ts';

export const GET = defineHandler.withValidator({
  query: z.object({ symbol: z.string().min(1) }),
})((_context, { query: { symbol } }): Promise<Envelope<ReportAnswer<ChipDay>>> =>
  answerFor(symbol, loadChipDays, `${symbol} 的籌碼資料抓取失敗`),
);
