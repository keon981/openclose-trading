import { defineHandler } from 'void';
import { z } from 'zod';
import type { TaiwanDividendRow } from '../../src/market/taiwan-dividends.ts';
import type { Envelope } from '../../src/rpc/envelope.ts';
import type { ReportAnswer } from '../../src/rpc/report.ts';
import { answerFor } from '../../src/server/answer-for.ts';
import { loadDividendRows } from '../../src/server/fundamentals.ts';

export const GET = defineHandler.withValidator({
  query: z.object({ symbol: z.string().min(1) }),
})((_context, { query: { symbol } }): Promise<Envelope<ReportAnswer<TaiwanDividendRow>>> =>
  answerFor(symbol, loadDividendRows, `${symbol} 的股利抓取失敗`),
);
