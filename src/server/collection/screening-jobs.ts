import { sql } from 'void/db';
import { collection, screenMetric } from '../../../db/schema.ts';
import { queryRows } from '../query.ts';
import { calculateAllMetrics, SCREENING_REPORT } from '../screening.ts';
import {
  findLastCollection,
  insertInParts,
  isOlderThan,
  saveReport,
  type CollectionJob,
} from './jobs.ts';

/** How often the metrics keep up while the history is still coming in, in hours. */
const PACE = 1 / 6;

const refreshMetrics = async (): Promise<boolean> => {
  const { date, rows } = await calculateAllMetrics();
  await saveReport(
    { date, report: SCREENING_REPORT, rowCount: rows.length },
    async (transaction) => {
      await transaction.delete(screenMetric);
      await insertInParts(rows, (part) => transaction.insert(screenMetric).values(part));
    },
  );
  return true;
};

/** Works the metrics out again once anything they are made of has come in since the last time. */
export const findScreeningJobs = async (): Promise<CollectionJob[]> => {
  const [last, [{ changedAt, isReady }]] = await Promise.all([
    findLastCollection(SCREENING_REPORT),
    queryRows<{ changedAt: number; isReady: boolean }>(sql`
      select extract(epoch from max(collected_at))::float8 * 1000 as "changedAt",
        count(distinct report) filter (where report in ('tpex-price', 'twse-price')) = 2
          as "isReady"
      from ${collection}
      where report ~ '^(tpex|twse|tdcc)-' and row_count > 0
    `),
  ]);
  const isCurrent = last && (last.collectedAt > changedAt || !isOlderThan(last, PACE));
  return isReady && !isCurrent ? [{ key: SCREENING_REPORT, run: refreshMetrics }] : [];
};
