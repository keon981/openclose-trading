import { defineHandler } from 'void';
import { MarketCollector } from '../../durable-objects/market-collector.ts';
import { succeed, type Envelope } from '../../src/rpc/envelope.ts';
import { countMissingReports } from '../../src/server/collection/exchange-jobs.ts';

export interface CollectionStatus {
  /** Daily reports not in yet; the first two years take a few hours to come in. */
  missingReports: number;
}

/** Has the server keep the market data up to date from here on. */
export const POST = defineHandler(async (): Promise<Envelope<CollectionStatus>> => {
  const [missingReports] = await Promise.all([
    countMissingReports(),
    MarketCollector.get('main').start(),
  ]);
  return succeed({ missingReports });
});
