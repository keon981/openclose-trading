const TURN_CHECK = 50;
/** A request the browser gave up on never says that it is done. */
const LONGEST_TURN = 10_000;

/** How long a source that failed is left alone, while what is known goes on being shown. */
export const FAILURE_REST = 60_000;

interface Turn {
  startedAt: number;
}

/** The turn now running on each name. */
const busy = new Map<string, Turn>();

/** What a turn on a series of daily bars is called, for all that write or drop one. */
export const nameSeriesTurn = (series: { isAdjusted: boolean; symbol: string }): string =>
  `${series.symbol}|${series.isAdjusted}`;

/** What a turn on a report is called, for all that write or drop one. */
export const nameReportTurn = (report: { kind: string; symbol: string }): string =>
  `${report.kind}|${report.symbol}`;

/**
 * Runs what brings the same thing up to date one at a time, so that two requests for it do not ask
 * the source twice. A request may only wait on timers of its own.
 */
export const takeTurn = async <Result>(
  name: string,
  work: () => Promise<Result>,
): Promise<Result> => {
  while (Date.now() - (busy.get(name)?.startedAt ?? 0) < LONGEST_TURN) {
    await new Promise((resolve) => {
      setTimeout(resolve, TURN_CHECK);
    });
  }
  const turn: Turn = { startedAt: Date.now() };
  busy.set(name, turn);
  try {
    return await work();
  } finally {
    // One that took too long has lost its turn to another, which is still running.
    if (busy.get(name) === turn) {
      busy.delete(name);
    }
  }
};
