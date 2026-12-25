import type { IndicatorConfig, OHLCBar } from '@tradecanvas/chart';

/** What an indicator cannot tell from the bars it is given. */
export interface ChartContext {
  /** Whether the chart draws bars that never traded, as Renko does, instead of the market's own. */
  hasMadeUpBars: () => boolean;
  /** Whether the newest bar is complete. Until then nothing on it counts. */
  isLastBarClosed: (bar: OHLCBar, config: IndicatorConfig) => boolean;
}
