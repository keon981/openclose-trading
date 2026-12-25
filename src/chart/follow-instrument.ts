import type { Chart } from '@tradecanvas/chart';
import type { Instrument } from '../market/types.ts';
import type { MarketFeed } from './data-feed.ts';

/** Calls `show` with the instrument on the chart, now and whenever another takes its place. */
export const followInstrument = (
  chart: Chart,
  feed: MarketFeed,
  symbol: string,
  show: (instrument: Instrument) => Promise<void> | void,
): void => {
  const follow = async (next: string): Promise<void> => {
    const instrument = await feed.findInstrument(next);
    if (instrument && chart.getSymbol() === next) {
      await show(instrument);
    }
  };
  const start = (next: string): void => {
    follow(next).catch((error: unknown) => console.error(`Following ${next} failed:`, error));
  };

  chart.on('symbolChange', ({ payload }) => start(payload.symbol));
  start(symbol);
};
