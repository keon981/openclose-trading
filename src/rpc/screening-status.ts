/** Why the screener's reports are asked for: what is missing, or the newest day over again. */
export const SCREENING_REASONS = ['button', 'open', 'refetch'] as const;

export type ScreeningReason = (typeof SCREENING_REASONS)[number];

/** How far the reports of the whole market are in. */
export interface ScreeningStatus {
  done: number;
  /** Why the last run came to an end early. */
  failure: string | null;
  isRunning: boolean;
  total: number;
}
