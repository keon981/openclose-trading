import { asc, db, eq, sql } from 'void/db';
import { holderDistribution, institutionFlow, marginBalance } from '../../db/schema.ts';
import type { ChipDay } from '../market/chips.ts';
import type { HolderDistribution } from '../market/fundamentals.ts';
import { queryRows } from './query.ts';

/** Every day collected for a Taiwan stock, oldest first. */
export const loadChipDays = (symbol: string): Promise<ChipDay[]> =>
  queryRows<ChipDay>(sql`
    select date::text as date,
      round(flow.dealer / 1000)::float8 as dealer,
      round(flow.foreign / 1000)::float8 as foreign,
      balance.margin,
      balance.short,
      round(flow.trust / 1000)::float8 as trust
    from (select * from ${institutionFlow} where symbol = ${symbol}) as flow
    full join (select * from ${marginBalance} where symbol = ${symbol}) as balance using (date)
    order by date
  `);

/** Every week collected for a Taiwan stock, oldest first. */
export const loadHolderWeeks = (symbol: string): Promise<HolderDistribution[]> =>
  db
    .select()
    .from(holderDistribution)
    .where(eq(holderDistribution.symbol, symbol))
    .orderBy(asc(holderDistribution.date));
