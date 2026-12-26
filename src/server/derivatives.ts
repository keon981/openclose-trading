import { asc, db, eq, sql } from 'void/db';
import {
  futuresPrice,
  institutionPosition,
  largeTraderPosition,
  optionPrice,
  putCallRatio,
} from '../../db/schema.ts';
import type {
  DerivativesDay,
  FuturesContractDay,
  OPTION_PRODUCT,
  PositionDay,
} from '../market/derivatives.ts';
import {
  findNearestContract,
  type OptionChain,
  type OptionContract,
  type OptionQuote,
} from '../market/option-chain.ts';
import type { FuturesProduct } from '../market/taiwan-futures.ts';
import type { ReportAnswer } from '../rpc/report.ts';
import { catchUpDerivatives, FUTURES_REPORTS } from './collection/derivative-jobs.ts';
import { queryRows } from './query.ts';

interface OptionRow extends OptionQuote {
  side: 'call' | 'put';
  strike: number;
}

/** What the institutions hold of a product on every day known, oldest first. */
export const loadPositionDays = async (
  product: FuturesProduct | typeof OPTION_PRODUCT,
): Promise<ReportAnswer<PositionDay>> => {
  const isLimited = await catchUpDerivatives(`positions-${product}`);
  const rows = await queryRows<PositionDay>(sql`
    select date::text as date, kind,
      sum(long_contracts - short_contracts) filter (where investor = 'dealer')::int as dealer,
      sum(long_contracts - short_contracts) filter (where investor = 'foreign')::int as foreign,
      sum(long_contracts - short_contracts) filter (where investor = 'trust')::int as trust
    from ${institutionPosition}
    where product = ${product}
    group by date, kind
    order by date, kind
  `);
  return { isLimited, rows };
};

const loadContracts = (): Promise<FuturesContractDay[]> =>
  queryRows<FuturesContractDay>(sql`
    select now.product, now.contract, now.date::text as date, now.close,
      now.close - before.settlement as change,
      now.volume + coalesce(night.volume, 0) as volume,
      now.open_interest as "openInterest",
      now.open_interest - before.open_interest as "openInterestChange",
      after.close as "nightClose",
      after.close - now.settlement as "nightChange"
    from (
      select product, max(date) as date from ${futuresPrice} where session = 'day' group by product
    ) as newest
    join ${futuresPrice} as now
      on now.product = newest.product and now.date = newest.date and now.session = 'day'
    left join ${futuresPrice} as night
      on night.product = now.product and night.date = now.date
        and night.contract = now.contract and night.session = 'night'
    left join lateral (
      select close from ${futuresPrice}
      where product = now.product and contract = now.contract and session = 'night'
        and date > now.date
      order by date
      limit 1
    ) as after on true
    left join lateral (
      select open_interest, settlement from ${futuresPrice}
      where product = now.product and contract = now.contract and session = 'day'
        and date < now.date
      order by date desc
      limit 1
    ) as before on true
    order by now.product, now.contract
  `);

export const loadDerivativesDay = async (): Promise<DerivativesDay> => {
  const isLimited = await catchUpDerivatives(...FUTURES_REPORTS, 'large-traders', 'put-call-ratio');
  const newest = db.select({ date: sql`max(date)` }).from(largeTraderPosition);
  const [contracts, largeTraders, ratios] = await Promise.all([
    loadContracts(),
    db.select().from(largeTraderPosition).where(eq(largeTraderPosition.date, newest)),
    db.select().from(putCallRatio).orderBy(asc(putCallRatio.date)),
  ]);
  return { contracts, isLimited, largeTraders, ratios };
};

/** The options of a contract, or of the nearest one, on the newest day; null before there is one. */
export const loadOptionChain = async (wanted?: string): Promise<OptionChain | null> => {
  await catchUpDerivatives('options');
  const contracts = await queryRows<OptionContract & { date: string }>(sql`
    select contract, date::text as date, max(expires_on)::text as "expiresOn"
    from ${optionPrice}
    where date = (select max(date) from ${optionPrice})
    group by contract, date
    order by max(expires_on), contract
  `);
  const [first] = contracts as (OptionContract & { date: string })[] | [undefined];
  if (!first) {
    return null;
  }
  const { date } = first;
  const contract =
    contracts.find((item) => item.contract === wanted)?.contract ??
    findNearestContract(contracts, date)?.contract ??
    first.contract;
  // Days on which nobody opened the options are missing, so this need not be the trading day before.
  const [{ comparedTo }] = await queryRows<{ comparedTo: string | null }>(sql`
    select max(date)::text as "comparedTo" from ${optionPrice} where date < ${date}
  `);
  const rows = await queryRows<OptionRow>(sql`
    select now.strike, now.side, now.ask, now.bid, now.close, now.delta, now.settlement,
      now.volume, now.open_interest as "openInterest",
      now.open_interest - before.open_interest as "openInterestChange"
    from ${optionPrice} as now
    left join ${optionPrice} as before
      on before.contract = now.contract and before.strike = now.strike
        and before.side = now.side and before.date = ${comparedTo}::date
    where now.date = ${date} and now.contract = ${contract}
    order by now.strike
  `);
  const strikes = [...Map.groupBy(rows, ({ strike }) => strike)].map(([strike, options]) => {
    const readSide = (wantedSide: OptionRow['side']): OptionQuote | null => {
      const row = options.find(({ side }) => side === wantedSide);
      if (!row) {
        return null;
      }
      const { side: _side, strike: _strike, ...quote } = row;
      return quote;
    };
    return { call: readSide('call'), put: readSide('put'), strike };
  });
  return {
    comparedTo,
    contract,
    contracts: contracts.map(({ contract: id, expiresOn }) => ({ contract: id, expiresOn })),
    date,
    strikes,
  };
};
