import { db, sql } from 'void/db';
import {
  collection,
  dailyPrice,
  holderDistribution,
  institutionFlow,
  marginBalance,
  monthlyRevenue,
  screenMetric,
} from '../../../db/schema.ts';
import { queryRows } from '../query.ts';
import { calculateAllMetrics, SCREENING_DAYS, SCREENING_REPORT } from '../screening.ts';
import { findLastCollection, insertInParts, saveReport } from './jobs.ts';

/** As far back as the metrics compare one with the one before. */
const KEPT_LISTS = 2;
/** Deleted rows leave their room behind; from this many on it is worth giving back. */
const ROOM_WORTH_FREEING = 100_000;

/** Whether the screener was ever filled, which the user starts by hand. */
export const hasMetrics = async (): Promise<boolean> =>
  (await findLastCollection(SCREENING_REPORT)) !== undefined;

export const refreshMetrics = async (): Promise<void> => {
  const { date, rows } = await calculateAllMetrics();
  await saveReport(
    { date, report: SCREENING_REPORT, rowCount: rows.length },
    async (transaction) => {
      await transaction.delete(screenMetric);
      await insertInParts(rows, (part) => transaction.insert(screenMetric).values(part));
    },
  );
};

/** Lets go of the days, weeks and months older than the metrics are made of. */
export const trimReports = async (): Promise<void> => {
  const days = [
    { count: SCREENING_DAYS.price, kind: 'price', table: dailyPrice },
    { count: SCREENING_DAYS.institution, kind: 'institution', table: institutionFlow },
    { count: SCREENING_DAYS.margin, kind: 'margin', table: marginBalance },
  ];
  for (const { count, kind, table } of days) {
    const [{ gone }] = await queryRows<{ gone: number }>(sql`
      with first as (
        select min(date) as date from (
          select distinct date from ${table} order by date desc limit ${count}
        ) as kept
      ),
      marks as (
        delete from ${collection}
        where report in (${`tpex-${kind}`}, ${`twse-${kind}`})
          and row_count > 0 and date < (select date from first)
      ),
      deleted as (delete from ${table} where date < (select date from first) returning 1)
      select count(*)::int as gone from deleted
    `);
    if (gone >= ROOM_WORTH_FREEING) {
      await db.execute(sql`vacuum full ${table}`);
    }
  }
  await db.execute(sql`
    delete from ${holderDistribution} where date not in (
      select distinct date from ${holderDistribution} order by date desc limit ${KEPT_LISTS}
    )
  `);
  await db.execute(sql`
    delete from ${monthlyRevenue} where month not in (
      select distinct month from ${monthlyRevenue} order by month desc limit ${KEPT_LISTS}
    )
  `);
};
