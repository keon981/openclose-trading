import { defineDurableState } from 'void/durable';
import { FinMindLimitError, LIMIT_BREAK } from '../src/market/finmind.ts';
import { readInstruments } from '../src/server/catalog.ts';
import { fillSavedBars } from '../src/server/daily-bars.ts';

interface RetryState {
  /** The stocks another source stood in for. */
  symbols: string[];
}

/** Room for the break to be over by the time the alarm goes off. */
const SLACK = 5000;

/** Returns those still to be done: FinMind may run out of requests again half way. */
const fillAll = async (symbols: string[]): Promise<string[]> => {
  const instruments = await readInstruments(symbols);
  for (const [index, instrument] of instruments.entries()) {
    try {
      await fillSavedBars(instrument);
    } catch (error) {
      if (error instanceof FinMindLimitError) {
        return instruments.slice(index).map(({ id }) => id);
      }
      console.error(`Filling in ${instrument.id} failed:`, error);
    }
  }
  return [];
};

/**
 * Gets the daily bars that FinMind had no requests left for, once it has some again. It only runs
 * while there are any, and leaves out what is on no watchlist by then.
 */
export const BarRetry = defineDurableState({
  async alarm(context) {
    const { state } = context;
    state.symbols = await fillAll(state.symbols);
    if (state.symbols.length > 0) {
      await context.setAlarm(Date.now() + LIMIT_BREAK + SLACK);
    }
  },
  initialState: { symbols: [] } as RetryState,
  methods: {
    async add(context, symbol: string) {
      const { symbols } = context.state;
      if (symbols.length === 0) {
        await context.setAlarm(Date.now() + LIMIT_BREAK + SLACK);
      }
      if (!symbols.includes(symbol)) {
        symbols.push(symbol);
      }
    },
  },
});

export default BarRetry;
