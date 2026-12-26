import type { ChartWidget } from '@tradecanvas/chart/widget';
import { isIntraday } from '../market/bars.ts';

interface ReplayBar {
  replayTimeText: () => string | undefined;
}

/**
 * Keeps the replay bar in step with the replay. TradeCanvas 3.17.1 takes the time zone setting for
 * the name of a zone there, breaks on 'exchange', and leaves the date, position and buttons as they
 * were. The bars of whole days, weeks and months are at midnight UTC, still the day before in New York.
 */
export const fixReplayBar = (widget: ChartWidget): void => {
  const chart = widget.getChart();
  const { replay } = widget as unknown as { replay: ReplayBar };
  const getTimeText = replay.replayTimeText.bind(replay);
  const getSetting = chart.getTimeZone.bind(chart);

  replay.replayTimeText = () => {
    // Only for as long as it asks: the settings dialog has to go on reading 'exchange'.
    chart.getTimeZone = () =>
      isIntraday(widget.getTimeframe()) ? chart.getEffectiveTimeZone() : 'UTC';
    try {
      return getTimeText();
    } finally {
      chart.getTimeZone = getSetting;
    }
  };
};
