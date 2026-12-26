import { defineHandler } from 'void';
import { MarketCollector } from '../../durable-objects/market-collector.ts';
import { succeed, type Envelope } from '../../src/rpc/envelope.ts';
import type { ScreeningStatus } from '../../src/rpc/screening-status.ts';

export const GET = defineHandler(async (): Promise<Envelope<ScreeningStatus>> =>
  succeed(await MarketCollector.get('main').getStatus()),
);
