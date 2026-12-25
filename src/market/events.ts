export interface DividendEvent {
  /** Per share, in the instrument's currency; null until it is announced. */
  cash: number | null;
  kind: 'dividend';
  /** The day the cash is paid, as `2026-12-24`. */
  paidOn: string | null;
  /** New shares handed out for each share held. */
  stock: number;
  time: number;
}

export interface EarningsEvent {
  /** Earnings per share. */
  actual: number | null;
  estimate: number | null;
  /** Whether the company has yet to confirm the date. */
  isDateEstimated: boolean;
  kind: 'earnings';
  /** The quarter reported on, as `2026 Q3`. */
  quarter: string | null;
  time: number;
}

export interface SplitEvent {
  kind: 'split';
  /** How many shares each share became; below 1 when shares were merged or cancelled. */
  ratio: number;
  time: number;
}

/** What a company did on a day, or is going to. It is stamped at the open, or when it was reported. */
export type MarketEvent = DividendEvent | EarningsEvent | SplitEvent;

export const sortEvents = (events: MarketEvent[]): MarketEvent[] =>
  events.toSorted((a, b) => a.time - b.time);
