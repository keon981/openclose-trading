import { defineHandler } from 'void';
import { z } from 'zod';
import type { ValuationDay } from '../../src/market/taiwan-financials.ts';
import type { Envelope } from '../../src/rpc/envelope.ts';
import type { ReportAnswer } from '../../src/rpc/report.ts';
import { answerFor } from '../../src/server/answer-for.ts';
import { loadValuationDays } from '../../src/server/fundamentals.ts';

export const GET = defineHandler.withValidator({
  query: z.object({ symbol: z.string().min(1) }),
})((_context, { query: { symbol } }): Promise<Envelope<ReportAnswer<ValuationDay>>> =>
  answerFor(symbol, loadValuationDays, `${symbol} 的估值抓取失敗`),
);
