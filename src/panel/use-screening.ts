import { useEffect, useEffectEvent, useState } from 'react';
import { fetch } from 'void/client';
import { unwrap } from '../rpc/envelope.ts';
import type { ScreeningReason, ScreeningStatus } from '../rpc/screening-status.ts';

const CHECK_EVERY = 3000;
const LONGEST_WAIT = 60_000;

/** How long to wait before a run is looked at again: twice as long after each failure in a row. */
export const getCheckWait = (failures: number): number =>
  Math.min(CHECK_EVERY * 2 ** failures, LONGEST_WAIT);

/** Whether a run that was going on, as far as the page knew, is over. */
export const hasEnded = (
  known: ScreeningStatus | undefined,
  { isRunning }: ScreeningStatus,
): boolean => Boolean(known?.isRunning) && !isRunning;

interface Screening {
  /** `days` is how many trading days of prices to keep from now on. */
  start: (reason: ScreeningReason, days?: number) => Promise<void>;
  status: ScreeningStatus | undefined;
}

const requestStart = async (reason: ScreeningReason, days?: number): Promise<ScreeningStatus> =>
  unwrap(await fetch('/api/start-screening', { body: { days, reason }, method: 'POST' }));

/** Has the screener catch up when it opens, and follows a run until it is over. */
export const useScreening = (onDone: () => void): Screening => {
  const [status, setStatus] = useState<ScreeningStatus>();
  const [failures, setFailures] = useState(0);

  const show = useEffectEvent((next: ScreeningStatus) => {
    setFailures(0);
    setStatus(next);
    if (hasEnded(status, next)) {
      onDone();
    }
  });

  // A tab that is hidden misses the end of a run. This comes again each time it shows.
  useEffect(() => {
    requestStart('open').then(
      (next) => show(next),
      (error: unknown) => console.error('The screener did not catch up:', error),
    );
  }, []);
  useEffect(() => {
    if (!status?.isRunning) {
      return undefined;
    }
    const check = async (): Promise<void> => {
      try {
        show(unwrap(await fetch('/api/get-screening-status')));
      } catch (error) {
        console.error('The state of the screener is unknown:', error);
        setFailures((count) => count + 1);
      }
    };
    const timer = setTimeout(() => void check(), getCheckWait(failures));
    return () => clearTimeout(timer);
  }, [failures, status]);

  return { start: async (reason, days) => setStatus(await requestStart(reason, days)), status };
};
