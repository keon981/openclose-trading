import { env } from 'void/env';
import { z } from 'zod';
import { SourceRefusal } from './source-refusal.ts';

interface FinMindQuery<Row extends z.ZodType> {
  dataId?: string;
  dataset: string;
  from: string;
  row: Row;
  to?: string;
}

const ENDPOINT = 'https://api.finmindtrade.com/api/v4/data';
const REQUEST_TIMEOUT = 40_000;
const OVER_LIMIT = 402;
const BLOCKED = 403;

/** How long FinMind is left alone once the requests of the hour are used up. */
export const LIMIT_BREAK = 10 * 60_000;

export class FinMindLimitError extends SourceRefusal {
  override name = 'FinMindLimitError';

  constructor() {
    super('FinMind 已達額度上限');
  }
}

/** FinMind lets nobody in from this address for a while, after too many requests at once. */
export class FinMindBlockedError extends SourceRefusal {
  override name = 'FinMindBlockedError';

  constructor() {
    super('FinMind 暫時封鎖了這個網路位址');
  }
}

/** How long FinMind keeps an address out. */
const BLOCK_BREAK = 30 * 60_000;

/** A dataset that the key, or having none, does not cover. */
export class FinMindPlanError extends Error {
  override name = 'FinMindPlanError';
}

let limitedUntil = 0;
let blockedUntil = 0;

const getHeaders = (): Record<string, string> => {
  const token = env.FINMIND_TOKEN;
  return token ? { Authorization: `Bearer ${token}` } : {};
};

/**
 * Why FinMind has no rows to give. A key that is wrong and a plan that is too low are both a 400,
 * which only the message tells apart: `Token is illegal.` and `Your level is free. …`
 */
const explainRefusal = async (response: Response, dataset: string): Promise<Error> => {
  const answer = z
    .object({ msg: z.string() })
    .safeParse(await response.json().catch(() => undefined));
  const message = answer.data?.msg ?? '';
  if (/your level/i.test(message)) {
    return new FinMindPlanError(`FinMind has no ${dataset} for this key: ${message}`);
  }
  if (/token/i.test(message)) {
    return new SourceRefusal('FinMind 的金鑰無效');
  }
  return new Error(`FinMind answered ${response.status} for ${dataset}: ${message}`);
};

/**
 * Reads a dataset of FinMind, which answers 300 requests an hour without a key and 600 with one.
 * Every dataset counts towards the same limit, so past it all of them fail for a while.
 */
export const fetchFinMind = async <Row extends z.ZodType>({
  dataId,
  dataset,
  from,
  row,
  to,
}: FinMindQuery<Row>): Promise<z.output<Row>[]> => {
  if (Date.now() < limitedUntil) {
    throw new FinMindLimitError();
  }
  if (Date.now() < blockedUntil) {
    throw new FinMindBlockedError();
  }
  const query = new URLSearchParams({
    dataset,
    start_date: from,
    ...(dataId ? { data_id: dataId } : {}),
    ...(to ? { end_date: to } : {}),
  });
  const response = await fetch(`${ENDPOINT}?${query}`, {
    headers: getHeaders(),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT),
  });
  if (response.status === OVER_LIMIT) {
    limitedUntil = Date.now() + LIMIT_BREAK;
    throw new FinMindLimitError();
  }
  if (response.status === BLOCKED) {
    blockedUntil = Date.now() + BLOCK_BREAK;
    throw new FinMindBlockedError();
  }
  if (!response.ok) {
    throw await explainRefusal(response, dataset);
  }
  return z.object({ data: z.array(row) }).parse(await response.json()).data;
};
