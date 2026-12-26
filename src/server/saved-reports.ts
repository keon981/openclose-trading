import { and, db, eq } from 'void/db';
import { savedReport } from '../../db/schema.ts';
import { FinMindLimitError } from '../market/finmind.ts';
import type { ReportAnswer } from '../rpc/report.ts';
import { isListed } from './listed.ts';
import { FAILURE_REST, nameReportTurn, takeTurn } from './turns.ts';

export interface SavedReport<Row> {
  checkedAt: number;
  rows: Row[];
}

export interface ReportSource<Row> {
  /** Gets the rows to keep, given those known so far. */
  fetchRows: (known: Row[]) => Promise<Row[]>;
  /** Whether there is no point in asking the source now. */
  isCurrent: (report: SavedReport<Row>) => Promise<boolean> | boolean;
  kind: string;
  symbol: string;
}

type ReportKey = Pick<ReportSource<unknown>, 'kind' | 'symbol'>;

const MOST_HELD = 60;

/** The reports of symbols on no watchlist, while the server runs; the oldest makes room. */
const held = new Map<string, SavedReport<unknown>>();

/** When each report whose source failed may be asked for again, while the server runs. */
const restUntil = new Map<string, number>();

const readReport = async <Row>(key: ReportKey): Promise<SavedReport<Row> | undefined> => {
  const { kind, symbol } = key;
  const [saved] = await db
    .select({ checkedAt: savedReport.checkedAt, rows: savedReport.rows })
    .from(savedReport)
    .where(and(eq(savedReport.symbol, symbol), eq(savedReport.kind, kind)));
  // A kind only ever holds the rows its own source gave.
  return (saved ?? held.get(nameReportTurn(key))) as SavedReport<Row> | undefined;
};

const keepReport = async (key: ReportKey, report: SavedReport<unknown>): Promise<void> => {
  const name = nameReportTurn(key);
  held.delete(name);
  if (await isListed(key.symbol)) {
    await db
      .insert(savedReport)
      .values({ ...report, kind: key.kind, symbol: key.symbol })
      .onConflictDoUpdate({ set: report, target: [savedReport.symbol, savedReport.kind] });
    return;
  }
  held.set(name, report);
  if (held.size > MOST_HELD) {
    const [oldest] = held.keys();
    held.delete(oldest);
  }
};

/** What is known of a stock, brought up to date first. What was known outlasts a failure. */
export const loadReport = <Row>(source: ReportSource<Row>): Promise<ReportAnswer<Row>> =>
  takeTurn(nameReportTurn(source), async () => {
    const name = nameReportTurn(source);
    const known = await readReport<Row>(source);
    const isResting = Date.now() < (restUntil.get(name) ?? 0);
    if (known && (isResting || (await source.isCurrent(known)))) {
      return { isLimited: false, rows: known.rows };
    }
    const checkedAt = Date.now();
    let rows: Row[];
    try {
      rows = await source.fetchRows(known?.rows ?? []);
    } catch (error) {
      if (!known) {
        throw error;
      }
      if (error instanceof FinMindLimitError) {
        return { isLimited: true, rows: known.rows };
      }
      console.error(`Bringing ${name} up to date failed:`, error);
      restUntil.set(name, Date.now() + FAILURE_REST);
      return { isLimited: false, rows: known.rows };
    }
    await keepReport(source, { checkedAt, rows });
    return { isLimited: false, rows };
  });

/** Gets a whole report again. The one known stays when that fails. */
export const refetchReport = <Row>(source: ReportSource<Row>): Promise<void> =>
  takeTurn(nameReportTurn(source), async () => {
    const checkedAt = Date.now();
    await keepReport(source, { checkedAt, rows: await source.fetchRows([]) });
  });
