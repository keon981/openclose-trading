/** One option of a chain after the newest day. */
export interface OptionQuote {
  ask: number | null;
  bid: number | null;
  close: number | null;
  delta: number | null;
  openInterest: number;
  /** Since the day the chain is compared to; null when it was not listed then. */
  openInterestChange: number | null;
  settlement: number | null;
  volume: number;
}

export interface OptionStrike {
  call: OptionQuote | null;
  put: OptionQuote | null;
  strike: number;
}

export interface OptionContract {
  /** A month as `202701`, or a week as `202612W5` or `202612F4`. */
  contract: string;
  expiresOn: string | null;
}

export interface OptionChain {
  /** The newest day known before `date`, which can be several trading days earlier. */
  comparedTo: string | null;
  contract: string;
  /** Everything listed, the nearest first. */
  contracts: OptionContract[];
  date: string;
  /** From the lowest up. */
  strikes: OptionStrike[];
}

/** The nearest contract that is still alive after `date`. */
export const findNearestContract = (
  contracts: OptionContract[],
  date: string,
): OptionContract | undefined =>
  contracts.find(({ expiresOn }) => expiresOn !== null && expiresOn > date) ?? contracts.at(0);

/** `202612W5` as `2026/12 W5`. */
export const describeContract = (contract: string): string =>
  `${contract.slice(0, 4)}/${contract.slice(4, 6)} ${contract.slice(6)}`.trimEnd();

/**
 * The price of the underlying that a chain implies: at the strike where a call and a put cost the
 * most alike, it is the strike plus what the call costs more.
 */
export const getImpliedPrice = (strikes: OptionStrike[]): number | null => {
  let nearest: { gap: number; strike: number } | undefined;
  for (const { call, put, strike } of strikes) {
    if (call?.settlement && put?.settlement) {
      const gap = call.settlement - put.settlement;
      if (!nearest || Math.abs(gap) < Math.abs(nearest.gap)) {
        nearest = { gap, strike };
      }
    }
  }
  return nearest ? nearest.strike + nearest.gap : null;
};

/** The strike with the most open interest on a side. */
export const findCrowdedStrike = (
  strikes: OptionStrike[],
  side: 'call' | 'put',
): { openInterest: number; strike: number } | null => {
  let crowded: { openInterest: number; strike: number } | null = null;
  for (const row of strikes) {
    const openInterest = row[side]?.openInterest ?? 0;
    if (openInterest > (crowded?.openInterest ?? 0)) {
      crowded = { openInterest, strike: row.strike };
    }
  }
  return crowded;
};
