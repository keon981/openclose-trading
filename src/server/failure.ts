import { FinMindLimitError } from '../market/finmind.ts';
import { fail, type Envelope } from '../rpc/envelope.ts';

/** Says why something could not be read: running out of requests passes, the rest is logged. */
export const explainFailure = (error: unknown, message: string): Envelope<never> => {
  if (error instanceof FinMindLimitError) {
    return fail('FinMind 已達額度上限，請稍後再試');
  }
  console.error(`${message}:`, error);
  return fail(message);
};
