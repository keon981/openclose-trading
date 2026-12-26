import { defineDurableState } from 'void/durable';
import { FinMindBlockedError, FinMindLimitError, LIMIT_BREAK } from '../src/market/finmind.ts';
import { readInstruments } from '../src/server/catalog.ts';
import { fillSavedBars } from '../src/server/daily-bars.ts';

interface RetryState {
  /** The stocks whose adjusted bars another source stood in for. State from before has none. */
  adjusted?: string[];
  /** The stocks whose bars as they traded another source stood in for. */
  symbols: string[];
}

/** Room for the break to be over by the time the alarm goes off. */
const SLACK = 5000;

/** Returns whether it is done with, which it is not when FinMind has no requests left again. */
const fill = async (symbol: string, isAdjusted: boolean): Promise<boolean> => {
  try {
    const [instrument] = await readInstruments([symbol]);
    if (instrument) {
      await fillSavedBars(instrument, isAdjusted);
    }
  } catch (error) {
    if (error instanceof FinMindLimitError || error instanceof FinMindBlockedError) {
      return false;
    }
    console.error(`Filling in ${symbol} failed:`, error);
  }
  return true;
};

/**
 * Gets the daily bars that a source had no requests left for, once it has some again. It only runs
 * while there are any, and leaves out what is on no watchlist by then. An alarm gets those of one
 * stock and sets the next: a chart that adds another waits for as long as an alarm runs.
 */
export const BarRetry = defineDurableState({
  async alarm(context) {
    const { adjusted = [], symbols } = context.state;
    const waiting = symbols.length > 0 ? symbols : adjusted;
    const [symbol] = waiting;
    if (symbol === undefined) {
      return;
    }
    if (!(await fill(symbol, waiting === adjusted))) {
      await context.setAlarm(Date.now() + LIMIT_BREAK + SLACK);
      return;
    }
    waiting.shift();
    if (symbols.length + adjusted.length > 0) {
      await context.setAlarm(Date.now());
    }
  },
  initialState: { symbols: [] } as RetryState,
  methods: {
    async add(context, symbol: string, isAdjusted: boolean) {
      const { state } = context;
      const adjusted = (state.adjusted ??= []);
      if (state.symbols.length + adjusted.length === 0) {
        await context.setAlarm(Date.now() + LIMIT_BREAK + SLACK);
      }
      const waiting = isAdjusted ? adjusted : state.symbols;
      if (!waiting.includes(symbol)) {
        waiting.push(symbol);
      }
    },
  },
});

export default BarRetry;
