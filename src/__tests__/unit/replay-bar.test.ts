import type { ChartWidget } from '@tradecanvas/chart/widget';
import { expect, it } from 'vite-plus/test';
import { fixReplayBar } from '../../chart/replay-bar.ts';

it('should give the replay bar the zone that the exchange is in, and nothing else', () => {
  const chart = {
    getEffectiveTimeZone: () => 'America/New_York',
    getTimeZone: () => 'exchange',
  };
  const replay = {
    replayTimeText: () =>
      new Intl.DateTimeFormat('en-US', { timeZone: chart.getTimeZone() }).format(0),
  };
  expect(() => replay.replayTimeText()).toThrow('Invalid time zone specified: exchange');

  fixReplayBar({ getChart: () => chart, replay } as unknown as ChartWidget);
  expect(replay.replayTimeText()).toBe('12/31/1969');
  expect(chart.getTimeZone()).toBe('exchange');
});
