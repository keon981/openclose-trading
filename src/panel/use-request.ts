import { useEffect, useEffectEvent, useState } from 'react';

interface Settled<Value> {
  data?: Value;
  error?: unknown;
  key: string;
}

export interface RequestState<Value> {
  data: Value | undefined;
  error: unknown;
  isLoading: boolean;
}

/** Loads what `key` stands for, again whenever it changes. An answer to an older key is dropped. */
export const useRequest = <Value>(
  key: string,
  load: (signal: AbortSignal) => Promise<Value>,
): RequestState<Value> => {
  const [settled, setSettled] = useState<Settled<Value>>();
  const start = useEffectEvent(load);

  useEffect(() => {
    const controller = new AbortController();
    start(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) {
          setSettled({ data, key });
        }
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setSettled({ error, key });
        }
      },
    );
    return () => controller.abort();
  }, [key]);

  const isCurrent = settled?.key === key;
  return {
    data: isCurrent ? settled.data : undefined,
    error: isCurrent ? settled.error : undefined,
    isLoading: !isCurrent,
  };
};
