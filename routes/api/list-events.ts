import { defineHandler } from 'void';
import { z } from 'zod';
import type { MarketEvent } from '../../src/market/events.ts';
import { fail, succeed, type Envelope } from '../../src/rpc/envelope.ts';
import { loadEvents } from '../../src/server/events.ts';
import { findInstruments } from '../../src/server/instruments.ts';

export const GET = defineHandler.withValidator({
  query: z.object({ symbol: z.string().min(1) }),
})(async (_context, { query: { symbol } }): Promise<Envelope<MarketEvent[]>> => {
  try {
    const [instrument] = await findInstruments([symbol]);
    return instrument ? succeed(await loadEvents(instrument)) : fail(`找不到商品 ${symbol}`);
  } catch (error) {
    console.error(`Events of ${symbol} failed:`, error);
    return fail(`${symbol} 的除權息與財報日暫時抓不到`);
  }
});
