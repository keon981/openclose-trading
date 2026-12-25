import { defineHandler } from 'void';
import { z } from 'zod';
import type { SymbolMatch } from '../../src/market/types.ts';
import { succeed, type Envelope } from '../../src/rpc/envelope.ts';
import { searchInstruments } from '../../src/server/instruments.ts';

export const GET = defineHandler.withValidator({
  query: z.object({
    limit: z.coerce.number().int().min(1).max(100),
    query: z.string().trim().min(1),
  }),
})(async (_context, { query }): Promise<Envelope<SymbolMatch[]>> =>
  succeed(await searchInstruments(query.query, query.limit)),
);
