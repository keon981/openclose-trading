const TURN_CHECK = 50;
/** A request the browser gave up on never says that it is done. */
const LONGEST_TURN = 10_000;

/** When the turn now running on each name began. */
const busy = new Map<string, number>();

/**
 * Runs what brings the same thing up to date one at a time, so that two requests for it do not ask
 * the source twice. A request may only wait on timers of its own.
 */
export const takeTurn = async <Result>(
  name: string,
  work: () => Promise<Result>,
): Promise<Result> => {
  while (Date.now() - (busy.get(name) ?? 0) < LONGEST_TURN) {
    await new Promise((resolve) => {
      setTimeout(resolve, TURN_CHECK);
    });
  }
  busy.set(name, Date.now());
  try {
    return await work();
  } finally {
    busy.delete(name);
  }
};
