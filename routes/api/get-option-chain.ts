import { defineHandler } from 'void';
import { z } from 'zod';
import type { OptionChain } from '../../src/market/option-chain.ts';
import { succeed, type Envelope } from '../../src/rpc/envelope.ts';
import { loadOptionChain } from '../../src/server/derivatives.ts';

/** Without a contract it answers with the nearest one. */
export const GET = defineHandler.withValidator({
  query: z.object({ contract: z.string().optional() }),
})(async (_context, { query: { contract } }): Promise<Envelope<OptionChain | null>> =>
  succeed(await loadOptionChain(contract)),
);
