import type { Instrument } from '../market/types.ts';
import { fail, succeed, type Envelope } from '../rpc/envelope.ts';
import { explainFailure } from './failure.ts';
import { findInstruments } from './instruments.ts';

/** Answers a request about one symbol, with `message` when `load` fails. */
export const answerFor = async <Value>(
  symbol: string,
  load: (instrument: Instrument) => Promise<Value>,
  message: string,
): Promise<Envelope<Value>> => {
  try {
    const [instrument] = await findInstruments([symbol]);
    return instrument ? succeed(await load(instrument)) : fail(`找不到商品 ${symbol}`);
  } catch (error) {
    return explainFailure(error, message);
  }
};
