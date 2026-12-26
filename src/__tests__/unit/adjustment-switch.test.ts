import type { ChartWidget } from '@tradecanvas/chart/widget';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import {
  addAdjustmentSwitch,
  isAdjusted,
  isFuturesAdjusted,
} from '../../chart/adjustment-switch.ts';
import type { MarketFeed } from '../../chart/data-feed.ts';
import type { Instrument } from '../../market/types.ts';

const open = async (instrument: Pick<Instrument, 'market' | 'type'>) => {
  const attributes = new Map<string, Record<string, unknown>>();
  const clicks = new Map<string, () => void>();
  const setTimeframe = vi.fn<(timeframe: string) => Promise<void>>(async () => undefined);
  const widget = {
    addStatusBarItem: ({ id, onClick }: { id: string; onClick: () => void }) => {
      const own: Record<string, unknown> = {};
      attributes.set(id, own);
      clicks.set(id, onClick);
      const set = (name: string, value: unknown) => {
        own[name] = value;
      };
      return { element: { setAttribute: set, toggleAttribute: set } };
    },
    getChart: () => ({ getSymbol: () => 'X', on: () => undefined }),
    getTimeframe: () => '1d',
    setTimeframe,
  } as unknown as ChartWidget;
  const feed = {
    findInstrument: async () => instrument,
    followSource: () => undefined,
  } as unknown as MarketFeed;
  addAdjustmentSwitch(widget, feed, 'X');
  await Promise.resolve();
  await Promise.resolve();
  return { attributes, clicks, setTimeframe };
};

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
  });
});
afterEach(() => vi.unstubAllGlobals());

it.each([
  ['taifex', 'futures', { adjusted: true, 'futures-adjusted': false }],
  ['tw', 'stock', { adjusted: false, 'futures-adjusted': true }],
  ['crypto', 'crypto', { adjusted: true, 'futures-adjusted': true }],
] as const)('should offer %s the switch it has a use for', async (market, type, hidden) => {
  const { attributes } = await open({ market, type });
  expect(Object.fromEntries([...attributes].map(([id, own]) => [id, own.hidden]))).toEqual(hidden);
});

it('should keep the switch of futures apart from that of stocks', async () => {
  const { attributes, clicks, setTimeframe } = await open({ market: 'taifex', type: 'futures' });
  expect([isAdjusted(), isFuturesAdjusted()]).toEqual([false, false]);
  clicks.get('futures-adjusted')?.();
  expect([isAdjusted(), isFuturesAdjusted()]).toEqual([false, true]);
  expect(attributes.get('futures-adjusted')).toMatchObject({ 'aria-pressed': 'true' });
  expect(setTimeframe).toHaveBeenCalledTimes(1);
});
