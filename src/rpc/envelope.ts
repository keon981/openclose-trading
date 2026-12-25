/** What every RPC route answers; the HTTP status only says whether the request itself went through. */
export type Envelope<T> = { data: T; ok: true } | { error: string; ok: false };

export const succeed = <T>(data: T): Envelope<T> => ({ data, ok: true });

export const fail = (error: string): Envelope<never> => ({ error, ok: false });

/** The data of a successful answer; a failed one throws its message. */
export const unwrap = <T>(envelope: Envelope<T>): T => {
  if (!envelope.ok) {
    throw new Error(envelope.error);
  }
  return envelope.data;
};
