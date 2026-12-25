import { defineHandler } from 'void';
import { z } from 'zod';
import { succeed, type Envelope } from '../../src/rpc/envelope.ts';
import { removeScreen } from '../../src/server/personal-data.ts';

export const POST = defineHandler.withValidator({ body: z.object({ id: z.string().min(1) }) })(
  async (_context, { body }): Promise<Envelope<null>> => {
    await removeScreen(body.id);
    return succeed(null);
  },
);
