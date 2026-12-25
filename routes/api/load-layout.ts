import { defineHandler } from 'void';
import { z } from 'zod';
import { succeed, type Envelope } from '../../src/rpc/envelope.ts';
import type { StoredLayout } from '../../src/rpc/personal-data.ts';
import { loadLayout } from '../../src/server/personal-data.ts';

export const GET = defineHandler.withValidator({
  query: z.object({ id: z.string().min(1) }),
})(async (_context, { query }): Promise<Envelope<StoredLayout | null>> =>
  succeed(await loadLayout(query.id)),
);
