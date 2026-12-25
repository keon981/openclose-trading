import { asc, db, eq, sql } from 'void/db';
import {
  collection,
  holderDistribution,
  institutionFlow,
  instrument,
  marginBalance,
} from '../../db/schema.ts';
import type { ChipDay } from '../market/chips.ts';
import type { HolderDistribution } from '../market/fundamentals.ts';
import { queryRows } from './query.ts';

/**
 * Every trading day collected for a Taiwan stock, oldest first. The exchange leaves a stock out of
 * the report of a day the institutions did not trade it on.
 */
export const loadChipDays = (symbol: string): Promise<ChipDay[]> =>
  queryRows<ChipDay>(sql`
    with flow as (select * from ${institutionFlow} where symbol = ${symbol}),
      balance as (select * from ${marginBalance} where symbol = ${symbol})
    select day.date::text as date,
      coalesce(flow.dealer, 0) / 1000 as dealer,
      coalesce(flow.foreign, 0) / 1000 as foreign,
      balance.margin,
      balance.short,
      coalesce(flow.trust, 0) / 1000 as trust
    from ${instrument} as listed
    join ${collection} as day on day.report = lower(listed.exchange) || '-institution'
    left join flow on flow.date = day.date
    left join balance on balance.date = day.date
    where listed.id = ${symbol}
      and day.row_count > 0
      and day.date >= (
        select min(date) from (select date from flow union all select date from balance) as known
      )
    order by day.date
  `);

/** Every week collected for a Taiwan stock, oldest first. */
export const loadHolderWeeks = (symbol: string): Promise<HolderDistribution[]> =>
  db
    .select()
    .from(holderDistribution)
    .where(eq(holderDistribution.symbol, symbol))
    .orderBy(asc(holderDistribution.date));
