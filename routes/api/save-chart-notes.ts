import { defineHandler } from 'void';
import { z } from 'zod';
import { succeed, type Envelope } from '../../src/rpc/envelope.ts';
import { chartNotesSchema } from '../../src/rpc/personal-data.ts';
import { saveChartNotes } from '../../src/server/personal-data.ts';

export const POST = defineHandler.withValidator({
  body: z.object({ notes: chartNotesSchema, symbol: z.string().min(1) }),
})(async (_context, { body }): Promise<Envelope<null>> => {
  await saveChartNotes(body.symbol, body.notes);
  return succeed(null);
});
