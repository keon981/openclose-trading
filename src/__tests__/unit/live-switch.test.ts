import type { ChartWidget } from '@tradecanvas/chart/widget';
import { expect, it, vi } from 'vite-plus/test';
import type { LiveState, MarketFeed } from '../../chart/data-feed.ts';
import { addLiveSwitch } from '../../chart/live-switch.ts';

const open = async (market: 'tw' | 'us') => {
  const setAttribute = vi.fn<(name: string, value: string) => void>();
  const setTimeframe = vi.fn<(timeframe: string) => Promise<void>>(async () => undefined);
  const setLive = vi.fn<(state: LiveState) => void>();
  const chart = { getSymbol: () => '2330', on: () => undefined };
  const widget = {
    addStatusBarItem: () => ({ element: { setAttribute } }),
    getChart: () => chart,
    getTimeframe: () => '1d',
    setTimeframe,
  } as unknown as ChartWidget;
  const feed = { findInstrument: async () => ({ market }), setLive } as unknown as MarketFeed;
  const show = addLiveSwitch(widget, feed, '2330', () => undefined);
  await Promise.resolve();
  await Promise.resolve();
  return { setAttribute, setLive, setTimeframe, show };
};

it('should not load the chart again when it is turned down at the start', async () => {
  const { setAttribute, setLive, setTimeframe, show } = await open('tw');
  show('starting');
  expect(setAttribute).toHaveBeenLastCalledWith('aria-pressed', 'false');
  show('off');
  expect(setTimeframe).not.toHaveBeenCalled();
  expect(setLive.mock.calls).toEqual([['starting'], ['off']]);
});

it('should load the chart once as it goes live and once as it stops', async () => {
  const { setAttribute, setTimeframe, show } = await open('tw');
  show('starting');
  show('on');
  expect(setAttribute).toHaveBeenLastCalledWith('aria-pressed', 'true');
  expect(setTimeframe).toHaveBeenCalledTimes(1);
  show('off');
  expect(setAttribute).toHaveBeenLastCalledWith('aria-pressed', 'false');
  expect(setTimeframe).toHaveBeenCalledTimes(2);
});

it('should leave a chart alone that is not of Taiwan', async () => {
  const { setTimeframe, show } = await open('us');
  show('starting');
  show('on');
  expect(setTimeframe).not.toHaveBeenCalled();
});
