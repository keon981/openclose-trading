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

/** How long FinMind is left alone once the requests of the hour are used up. */
export const LIMIT_BREAK = 10 * 60_000;

export class FinMindLimitError extends SourceRefusal {
  override name = 'FinMindLimitError';

  constructor() {
    super('FinMind 已達額度上限');
  }
}

/** A dataset that the key, or having none, does not cover. */
export class FinMindPlanError extends Error {
  override name = 'FinMindPlanError';
}

let limitedUntil = 0;

const getHeaders = (): Record<string, string> => {
  const token = env.FINMIND_TOKEN;
  return token ? { Authorization: `Bearer ${token}` } : {};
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
  if (response.status >= 400 && response.status < 500) {
    throw new FinMindPlanError(`FinMind refused ${dataset} with ${response.status}`);
  }
  if (!response.ok) {
    throw new Error(`FinMind answered ${response.status} for ${dataset}`);
  }
  const answer = z.object({ data: z.array(row).optional() }).parse(await response.json());
  if (!answer.data) {
    throw new FinMindPlanError(`FinMind has no ${dataset} for this key`);
  }
  return answer.data;
};
