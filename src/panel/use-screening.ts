import { useEffect, useEffectEvent, useState } from 'react';
import { fetch } from 'void/client';
import { unwrap } from '../rpc/envelope.ts';
import type { ScreeningReason, ScreeningStatus } from '../rpc/screening-status.ts';

const CHECK_EVERY = 3000;

interface Screening {
  start: (reason: ScreeningReason) => Promise<void>;
  status: ScreeningStatus | undefined;
}

const requestStart = async (reason: ScreeningReason): Promise<ScreeningStatus> =>
  unwrap(await fetch('/api/start-screening', { body: { reason }, method: 'POST' }));

/** Has the screener catch up when it opens, and follows a run until it is over. */
export const useScreening = (onDone: () => void): Screening => {
  const [status, setStatus] = useState<ScreeningStatus>();

  const check = useEffectEvent(async (last: ScreeningStatus) => {
    try {
      const next = unwrap(await fetch('/api/get-screening-status'));
      setStatus(next);
      if (!next.isRunning) {
        onDone();
      }
    } catch (error) {
      console.error('The state of the screener is unknown:', error);
      setStatus({ ...last });
    }
  });

  useEffect(() => {
    requestStart('open').then(setStatus, (error: unknown) =>
      console.error('The screener did not catch up:', error),
    );
  }, []);
  useEffect(() => {
    if (!status?.isRunning) {
      return undefined;
    }
    const timer = setTimeout(() => void check(status), CHECK_EVERY);
    return () => clearTimeout(timer);
  }, [status]);

  return { start: async (reason) => setStatus(await requestStart(reason)), status };
};
