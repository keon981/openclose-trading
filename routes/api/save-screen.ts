import { defineHandler } from 'void';
import { succeed, type Envelope } from '../../src/rpc/envelope.ts';
import { screenSchema } from '../../src/rpc/personal-data.ts';
import { saveScreen } from '../../src/server/personal-data.ts';

export const POST = defineHandler.withValidator({ body: screenSchema })(async (
  _context,
  { body },
): Promise<Envelope<null>> => {
  await saveScreen(body);
  return succeed(null);
});
