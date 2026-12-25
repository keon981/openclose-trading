import { defineHandler } from 'void';
import { succeed, type Envelope } from '../../src/rpc/envelope.ts';
import type { StoredLayoutSummary } from '../../src/rpc/personal-data.ts';
import { listLayouts } from '../../src/server/personal-data.ts';

export const GET = defineHandler(async (): Promise<Envelope<StoredLayoutSummary[]>> =>
  succeed(await listLayouts()),
);
