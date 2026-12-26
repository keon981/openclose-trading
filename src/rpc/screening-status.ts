/** Why the screener's reports are asked for: what is missing, or the newest day over again. */
export const SCREENING_REASONS = ['button', 'open', 'refetch'] as const;

export type ScreeningReason = (typeof SCREENING_REASONS)[number];

/**
 * How many trading days of prices the screener is made of. The least covers the days of the chips,
 * whose holidays only the prices tell.
 */
export const PRICE_DAYS = { least: 60, most: 1000, usual: 250 };

/** How far the reports of the whole market are in. */
export interface ScreeningStatus {
  /** How many trading days of prices are kept. */
  days: number;
  done: number;
  /** Why the last run came to an end early. */
  failure: string | null;
  isRunning: boolean;
  total: number;
}
