/** What is known of a stock from a source that only answers so often. */
export interface ReportAnswer<Row> {
  /** Whether newer rows are missing because the source has no requests left. */
  isLimited: boolean;
  rows: Row[];
}

export const FUNDAMENTAL_KINDS = [
  'valuation',
  'revenue',
  'income',
  'balance',
  'cash-flow',
  'dividends',
] as const;

/** The reports on a company, each of which is asked for on its own. */
export type FundamentalKind = (typeof FUNDAMENTAL_KINDS)[number];
