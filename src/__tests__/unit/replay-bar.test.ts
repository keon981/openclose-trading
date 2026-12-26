import type { ChartWidget } from '@tradecanvas/chart/widget';
import { expect, it } from 'vite-plus/test';
import { fixReplayBar } from '../../chart/replay-bar.ts';

const open = (timeframe: string, time: number) => {
  const chart = {
    getEffectiveTimeZone: () => 'America/New_York',
    getTimeZone: () => 'exchange',
  };
  const replay = {
    replayTimeText: () =>
      new Intl.DateTimeFormat('en-US', {
        dateStyle: 'short',
        timeStyle: 'short',
        timeZone: chart.getTimeZone(),
      }).format(time),
  };
  const widget = { getChart: () => chart, getTimeframe: () => timeframe, replay };
  return { chart, replay, widget: widget as unknown as ChartWidget };
};

it('should give the replay bar the zone that the exchange is in, and nothing else', () => {
  const { chart, replay, widget } = open('30m', Date.UTC(2026, 11, 24, 14, 30));
  expect(() => replay.replayTimeText()).toThrow('Invalid time zone specified: exchange');

  fixReplayBar(widget);
  expect(replay.replayTimeText()).toMatch(/^12\/24\/26, 9:30/);
  expect(chart.getTimeZone()).toBe('exchange');
});

it('should show the bar of a day, week or month under its own date', () => {
  for (const timeframe of ['1d', '1w', '1M']) {
    const { chart, replay, widget } = open(timeframe, Date.UTC(2026, 11, 1));
    fixReplayBar(widget);
    expect(replay.replayTimeText()).toMatch(/^12\/1\/26/);
    expect(chart.getTimeZone()).toBe('exchange');
  }
});
