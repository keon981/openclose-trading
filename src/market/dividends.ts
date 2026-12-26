import { getTradingDate, type TradingCalendar } from './sessions.ts';
import { isTaiwanSecurityType, type Bar, type Instrument } from './types.ts';

/**
 * Whether an instrument can pay dividends, so that its prices can be adjusted for them. The notes
 * of Taiwan are left out, though a few do pay.
 */
export const paysDividends = ({ market, type }: Pick<Instrument, 'market' | 'type'>): boolean =>
  (market === 'tw' || market === 'us') && isTaiwanSecurityType(type) && type !== 'etn';

export const scaleBar = (bar: Bar, factor: number): Bar => ({
  ...bar,
  close: bar.close * factor,
  high: bar.high * factor,
  low: bar.low * factor,
  open: bar.open * factor,
});

/**
 * Multiplies intraday bars by the factor of the day each belongs to. Both are oldest first, and the
 * factors go on past the bars when these are a page of older ones.
 */
export const adjustIntradayBars = (
  bars: Bar[],
  factors: Map<number, number>,
  calendar: TradingCalendar,
): Bar[] => {
  const newest = bars.at(-1);
  if (!newest) {
    return [];
  }
  const newestDay = getTradingDate(newest.time, calendar);
  // A day may have no factor yet, and takes that of the next one. Nothing was paid out after the last.
  let factor = [...factors].find(([day]) => day > newestDay)?.[1] ?? 1;
  return bars
    .toReversed()
    .map((bar) => {
      factor = factors.get(getTradingDate(bar.time, calendar)) ?? factor;
      return scaleBar(bar, factor);
    })
    .toReversed();
};
