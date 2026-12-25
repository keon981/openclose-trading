import { getTradingDate, type TradingCalendar } from './sessions.ts';
import type { Bar, Instrument } from './types.ts';

/** Whether an instrument can pay dividends, so that its prices can be adjusted for them. */
export const paysDividends = ({ market, type }: Pick<Instrument, 'market' | 'type'>): boolean =>
  (market === 'tw' || market === 'us') && (type === 'etf' || type === 'stock');

export const scaleBar = (bar: Bar, factor: number): Bar => ({
  ...bar,
  close: bar.close * factor,
  high: bar.high * factor,
  low: bar.low * factor,
  open: bar.open * factor,
});

/** Multiplies intraday bars, oldest first, by the factor of the day each belongs to. */
export const adjustIntradayBars = (
  bars: Bar[],
  factors: Map<number, number>,
  calendar: TradingCalendar,
): Bar[] => {
  // The newest day may have no factor yet; nothing was paid out after it.
  let factor = 1;
  return bars
    .toReversed()
    .map((bar) => {
      factor = factors.get(getTradingDate(bar.time, calendar)) ?? factor;
      return scaleBar(bar, factor);
    })
    .toReversed();
};
