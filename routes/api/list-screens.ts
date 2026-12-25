import { defineHandler } from 'void';
import type { Screen } from '../../src/market/screening.ts';
import { succeed, type Envelope } from '../../src/rpc/envelope.ts';
import { listScreens } from '../../src/server/personal-data.ts';

export const GET = defineHandler(async (): Promise<Envelope<Screen[]>> =>
  succeed(await listScreens()),
);
