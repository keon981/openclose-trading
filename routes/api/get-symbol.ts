import { defineHandler } from 'void';
import { z } from 'zod';
import type { Instrument } from '../../src/market/types.ts';
import { succeed, type Envelope } from '../../src/rpc/envelope.ts';
import { findInstruments } from '../../src/server/instruments.ts';

export const GET = defineHandler.withValidator({
  query: z.object({ symbol: z.string().min(1) }),
})(async (_context, { query }): Promise<Envelope<Instrument | null>> => {
  const [instrument] = await findInstruments([query.symbol]);
  return succeed(instrument ?? null);
});
