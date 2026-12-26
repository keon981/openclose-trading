import { defineHandler } from 'void';
import { z } from 'zod';
import type { StatementItem } from '../../src/market/taiwan-financials.ts';
import type { Envelope } from '../../src/rpc/envelope.ts';
import type { ReportAnswer } from '../../src/rpc/report.ts';
import { answerFor } from '../../src/server/answer-for.ts';
import { loadStatementItems } from '../../src/server/fundamentals.ts';

export const GET = defineHandler.withValidator({
  query: z.object({
    kind: z.enum(['balance', 'cash-flow', 'income']),
    symbol: z.string().min(1),
  }),
})((_context, { query: { kind, symbol } }): Promise<Envelope<ReportAnswer<StatementItem>>> =>
  answerFor(
    symbol,
    (instrument) => loadStatementItems(instrument, kind),
    `${symbol} 的財報抓取失敗`,
  ),
);
