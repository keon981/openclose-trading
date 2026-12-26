import type { IndicatorConfig, IndicatorPluginHost } from '@tradecanvas/chart';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { DayLoader } from '../../chart/day-loader.ts';

const makeConfig = (instanceId: string) => ({ instanceId }) as IndicatorConfig;
const CONFIG = makeConfig('a');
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

it('should load once more when it is told to in the middle of a load', async () => {
  const answers: ((days: string[]) => void)[] = [];
  fetchDays.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
  const { loader, read, seen } = createLoader();
  read();
  loader.reload('2330');
  loader.reload('2330');
  expect(fetchDays).toHaveBeenCalledTimes(1);

  answers[0](['old']);
  await vi.advanceTimersByTimeAsync(0);
  expect(fetchDays).toHaveBeenCalledTimes(2);
  answers[1](['new']);
  await vi.advanceTimersByTimeAsync(0);
  expect(seen).toEqual([undefined, ['old'], ['new']]);
  expect(fetchDays).toHaveBeenCalledTimes(2);
});

it('should load once more after a load that failed as well', async () => {
  fetchDays.mockRejectedValueOnce(new Error('down')).mockResolvedValue(['new']);
  const { loader, read, seen } = createLoader();
  read();
  loader.reload('2330');
  await vi.advanceTimersByTimeAsync(0);
  expect(seen).toEqual([undefined, [], ['new']]);
});

it('should calculate again only what still shows the key it reloads', async () => {
  fetchDays.mockResolvedValue(['day']);
  const loader = new DayLoader(fetchDays);
  const recompute = vi.fn<(config: IndicatorConfig) => void>();
  loader.connect({ recompute });
  const [stays, moves, goes] = ['stays', 'moves', 'goes'].map(makeConfig);
  for (const config of [stays, moves, goes]) {
    loader.read('2330', config);
  }
  loader.read('2317', moves);
  loader.release('goes');
  await vi.advanceTimersByTimeAsync(0);
  recompute.mockClear();

  loader.reload('2330');
  await vi.advanceTimersByTimeAsync(0);
  expect(recompute.mock.calls).toEqual([[stays]]);
});

it('should not keep old days for the next reader when nothing shows them', async () => {
  fetchDays.mockResolvedValueOnce(['old']).mockResolvedValue(['new']);
  const { loader, read, seen } = createLoader();
  read();
  await vi.advanceTimersByTimeAsync(0);
  loader.release('a');
  loader.reload('2330');
  expect(fetchDays).toHaveBeenCalledTimes(1);
  read();
  await vi.advanceTimersByTimeAsync(0);
  expect(seen).toEqual([undefined, ['old'], undefined, ['new']]);
});
