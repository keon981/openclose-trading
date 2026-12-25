import { defineHandler } from 'void';
import { z } from 'zod';
import { QuoteGateway } from '../../durable-objects/quote-gateway.ts';
import type { SymbolMatch } from '../../src/market/types.ts';
import { succeed, type Envelope } from '../../src/rpc/envelope.ts';
import { findInstruments } from '../../src/server/instruments.ts';

/** Keeps the symbols polled for a while and answers with those that exist. */
export const POST = defineHandler.withValidator({
  body: z.object({ symbols: z.array(z.string().min(1)) }),
})(async (_context, { body }): Promise<Envelope<SymbolMatch[]>> => {
  const instruments = await findInstruments([...new Set(body.symbols)]);
  await QuoteGateway.get('main').watch(instruments.map(({ id }) => id));
  return succeed(instruments.map(({ exchange, id, name, type }) => ({ exchange, id, name, type })));
});
