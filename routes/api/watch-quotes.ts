import { defineHandler } from 'void';
import { z } from 'zod';
import { QuoteGateway } from '../../durable-objects/quote-gateway.ts';
import type { SymbolMatch } from '../../src/market/types.ts';
import { succeed, type Envelope } from '../../src/rpc/envelope.ts';
import { findInstruments } from '../../src/server/instruments.ts';

interface WatchedQuotes {
  items: SymbolMatch[];
  /** Why the stocks of Taiwan are not live, though the page asked for it. */
  refusal?: string;
}

/** Keeps the symbols polled for a while and answers with those that exist. */
export const POST = defineHandler.withValidator({
  body: z.object({
    /** Whether the page has just been opened, and wants prices of now. */
    isOpening: z.boolean(),
    /** Whether the page wants the stocks of Taiwan live: `start` when it was just switched on. */
    live: z.enum(['keep', 'off', 'start']),
    symbols: z.array(z.string().min(1)),
  }),
})(async (_context, { body }): Promise<Envelope<WatchedQuotes>> => {
  const { isOpening, live, symbols } = body;
  const instruments = await findInstruments([...new Set(symbols)]);
  const refusal = await QuoteGateway.get('main').watch(
    instruments.map(({ id }) => id),
    { isOpening, live },
  );
  const items = instruments.map(({ exchange, id, name, type }) => ({ exchange, id, name, type }));
  return succeed({ items, refusal });
});
