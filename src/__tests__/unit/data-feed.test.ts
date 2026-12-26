import { beforeEach, expect, it, vi } from 'vite-plus/test';
import type { Bar, Instrument, SourcedBars } from '../../market/types.ts';

const { answer, asked } = vi.hoisted(() => ({
  answer: { bars: [] as Bar[], instrument: {} as Instrument },
  asked: vi.fn<(path: string, query?: { isAdjusted?: string }) => void>(),
}));
vi.mock('void/client', () => ({
  fetch: async (path: string, { query }: { query?: { isAdjusted?: string } } = {}) => {
    asked(path, query);
    const bars: SourcedBars = { bars: answer.bars, isStandIn: false, source: 'fugle' };
    return { data: path === '/api/get-bars' ? bars : answer.instrument, success: true };
  },
}));
vi.mock('../../rpc/envelope.ts', () => ({ unwrap: ({ data }: { data: unknown }) => data }));
vi.mock('../../chart/adjustment-switch.ts', () => ({
  canAdjust: () => false,
  isAdjusted: () => false,
  isFuturesAdjusted: () => true,
}));

const { createDataFeed } = await import('../../chart/data-feed.ts');

const at = (clock: string): number => Date.parse(`${clock}:00+08:00`);
const toBar = (time: number, price = 10): Bar => ({
  close: price,
  high: price,
  low: price,
  open: price,
  time,
  volume: 100,
});
const toQuote = (time: number, last: number) => ({
  high: 15,
  last,
  low: 9,
  open: 10,
  prevClose: 10,
  time,
  volume: 500,
});
const STOCK = {
  delayMinutes: 20,
  id: '2330',
  market: 'tw',
  sourceSymbol: '2330.TW',
  timeZone: 'Asia/Taipei',
  type: 'stock',
} as Instrument;

const countLoads = (): number =>
  asked.mock.calls.filter(([path]) => path === '/api/get-bars').length;

const open = async (instrument: Instrument, timeframe: '1d' | '30m', isLive = false) => {
  answer.instrument = instrument;
  const feed = createDataFeed();
  feed.setLive(isLive ? 'on' : 'off');
  const series = { symbol: instrument.id, timeframe } as const;
  await feed.getBars({ ...series, countBack: 10, signal: new AbortController().signal });
  const bar = vi.fn<(bar: Bar, closed: boolean) => void>();
  feed.subscribeBars(series, { bar, connection: vi.fn<() => void>() } as never);
  // A chart first takes up the quote known before it opened: there is none.
  await vi.advanceTimersByTimeAsync(0);
  asked.mockClear();
  return { bar, feed };
};

beforeEach(() => {
  vi.useFakeTimers({ now: at('2026-12-24T10:00') });
  asked.mockClear();
});

it('should leave the day of a Taiwan stock alone unless it is live', async () => {
  answer.bars = [toBar(Date.UTC(2026, 11, 23))];
  const { bar, feed } = await open(STOCK, '1d');
  await feed.showQuote('2330', toQuote(at('2026-12-24T10:00'), 12));
  expect(bar).not.toHaveBeenCalled();
  expect(countLoads()).toBe(0);
});

it('should move the day of a live stock by its quotes alone', async () => {
  answer.bars = [toBar(Date.UTC(2026, 11, 23))];
  const { bar, feed } = await open(STOCK, '1d', true);
  await feed.showQuote('2330', toQuote(at('2026-12-24T10:00'), 12));
  await feed.showQuote('2330', toQuote(at('2026-12-24T10:01'), 13));
  expect(bar.mock.calls.map(([{ close, time }]) => [close, time])).toEqual([
    [12, Date.UTC(2026, 11, 24)],
    [13, Date.UTC(2026, 11, 24)],
  ]);
  expect(countLoads()).toBe(0);
});

it('should show the price that came in before the server said that it was live', async () => {
  answer.bars = [toBar(Date.UTC(2026, 11, 23))];
  const { bar, feed } = await open(STOCK, '1d');
  feed.setLive('starting');
  await feed.showQuote('2330', toQuote(at('2026-12-24T10:00'), 12));
  expect(bar).not.toHaveBeenCalled();
  feed.setLive('on');
  // The chart loads again and takes up the newest price.
  const series = { symbol: '2330', timeframe: '1d' } as const;
  feed.subscribeBars(series, { bar, connection: vi.fn<() => void>() } as never);
  await vi.advanceTimersByTimeAsync(0);
  expect(bar.mock.calls.map(([{ close }]) => close)).toEqual([12]);
});

it('should ask for the bars once a minute at most, and move the last one in between', async () => {
  answer.bars = [toBar(at('2026-12-24T09:30')), toBar(at('2026-12-24T10:00'))];
  const { bar, feed } = await open({ ...STOCK, id: 'X', market: 'us' }, '30m');
  const start = at('2026-12-24T10:05');
  for (const seconds of [0, 15, 30, 45]) {
    await feed.showQuote('X', toQuote(start + seconds * 1000, 11));
  }
  expect(countLoads()).toBe(1);
  expect(bar).toHaveBeenLastCalledWith({ ...answer.bars[1], close: 11, high: 11 }, false);
  await feed.showQuote('X', toQuote(start + 60_000, 11));
  expect(countLoads()).toBe(2);
});

it('should not put a price into a bar it does not belong to', async () => {
  answer.bars = [toBar(at('2026-12-24T09:30'))];
  const { bar, feed } = await open({ ...STOCK, id: 'X', market: 'us' }, '30m');
  await feed.showQuote('X', toQuote(at('2026-12-24T10:05'), 11));
  bar.mockClear();
  await feed.showQuote('X', toQuote(at('2026-12-24T10:05') + 1000, 12));
  expect(bar).not.toHaveBeenCalled();
});

it('should ask for futures by the switch of their own', async () => {
  const feed = createDataFeed();
  const range = { countBack: 10, signal: new AbortController().signal, timeframe: '1d' } as const;
  await feed.getBars({ ...range, symbol: 'TXF1!' });
  await feed.getBars({ ...range, symbol: '2330' });
  expect(asked.mock.calls.map(([, query]) => query?.isAdjusted)).toEqual(['true', 'false']);
});
