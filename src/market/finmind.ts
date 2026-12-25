import { z } from 'zod';

interface FinMindQuery<Row extends z.ZodType> {
  dataId?: string;
  dataset: string;
  from: string;
  row: Row;
  to?: string;
}

const ENDPOINT = 'https://api.finmindtrade.com/api/v4/data';
const REQUEST_TIMEOUT = 40_000;

/** Reads a dataset of FinMind, which answers 300 requests an hour without a key. */
export const fetchFinMind = async <Row extends z.ZodType>({
  dataId,
  dataset,
  from,
  row,
  to,
}: FinMindQuery<Row>): Promise<z.output<Row>[]> => {
  const query = new URLSearchParams({
    dataset,
    start_date: from,
    ...(dataId ? { data_id: dataId } : {}),
    ...(to ? { end_date: to } : {}),
  });
  const response = await fetch(`${ENDPOINT}?${query}`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT),
  });
  if (!response.ok) {
    throw new Error(`FinMind answered ${response.status} for ${dataset}`);
  }
  return z.object({ data: z.array(row) }).parse(await response.json()).data;
};
