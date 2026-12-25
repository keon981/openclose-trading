import type { ChartContext } from '../../chart/chart-context.ts';

/** A chart of the market's own bars, all of them complete. */
export const CLOSED_CHART: ChartContext = {
  hasMadeUpBars: () => false,
  isLastBarClosed: () => true,
};
