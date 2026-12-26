import type { IndicatorConfig, IndicatorPluginHost } from '@tradecanvas/chart';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { DayLoader } from '../../chart/day-loader.ts';

const CONFIG = { instanceId: 'a' } as IndicatorConfig;
const MINUTE = 60_000;

const fetchDays = vi.fn<(key: string) => Promise<string[]>>();

/** With a chart that, as the real one does, reads again each time it is told to calculate. */
const createLoader = () => {
  const loader = new DayLoader(fetchDays);
  const seen: (string[] | undefined)[] = [];
  const read = (): void => void seen.push(loader.read('2330', CONFIG));
  loader.connect({ recompute: read } as unknown as IndicatorPluginHost);
  return { loader, read, seen };
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockReturnValue(undefined);
  fetchDays.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('should ask again soon after a failure, but not over and over', async () => {
  fetchDays.mockRejectedValueOnce(new Error('down')).mockResolvedValue(['day']);
  const { read, seen } = createLoader();
  read();
  await vi.advanceTimersByTimeAsync(29_000);
  read();
  expect(seen).toEqual([undefined, [], []]);
  expect(fetchDays).toHaveBeenCalledTimes(1);

  await vi.advanceTimersByTimeAsync(1000);
  read();
  await vi.advanceTimersByTimeAsync(0);
  expect(fetchDays).toHaveBeenCalledTimes(2);
  expect(seen.at(-1)).toEqual(['day']);
});

it('should keep the days it knows through a failure', async () => {
  fetchDays.mockResolvedValueOnce(['old']).mockRejectedValueOnce(new Error('down'));
  const { loader, read, seen } = createLoader();
  read();
  await vi.advanceTimersByTimeAsync(0);
  loader.reload('2330');
  await vi.advanceTimersByTimeAsync(0);
  expect(seen.at(-1)).toEqual(['old']);
});

it('should not ask again for ten minutes after an answer', async () => {
  fetchDays.mockResolvedValue(['day']);
  const { read } = createLoader();
  read();
  await vi.advanceTimersByTimeAsync(10 * MINUTE - 1);
  read();
  expect(fetchDays).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  read();
  expect(fetchDays).toHaveBeenCalledTimes(2);
});
