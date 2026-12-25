import { defineHandler } from 'void';
import { succeed, type Envelope } from '../../src/rpc/envelope.ts';
import { storedLayoutSchema } from '../../src/rpc/personal-data.ts';
import { saveLayout } from '../../src/server/personal-data.ts';

export const POST = defineHandler.withValidator({ body: storedLayoutSchema })(async (
  _context,
  { body },
): Promise<Envelope<null>> => {
  await saveLayout(body);
  return succeed(null);
});
