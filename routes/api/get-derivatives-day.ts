import { defineHandler } from 'void';
import type { DerivativesDay } from '../../src/market/derivatives.ts';
import { succeed, type Envelope } from '../../src/rpc/envelope.ts';
import { loadDerivativesDay } from '../../src/server/derivatives.ts';

export const GET = defineHandler(async (): Promise<Envelope<DerivativesDay>> =>
  succeed(await loadDerivativesDay()),
);
