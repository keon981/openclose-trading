import { beforeEach, expect, it, vi } from 'vite-plus/test';

interface RetryState {
  adjusted?: string[];
  symbols: string[];
}

interface Context {
  setAlarm: (time: number) => Promise<void>;
  state: RetryState;
}

interface Retry {
  alarm: (context: Context) => Promise<void>;
  methods: { add: (context: Context, symbol: string, isAdjusted: boolean) => Promise<void> };
}

const fillSavedBars = vi.hoisted(() =>
  vi.fn<(instrument: { id: string }, isAdjusted: boolean) => Promise<void>>(),
);
vi.mock('void/durable', () => ({ defineDurableState: (options: unknown) => options }));
vi.mock('void/env', () => ({ env: {} }));
vi.mock('../../server/daily-bars.ts', () => ({ fillSavedBars }));
vi.mock('../../server/catalog.ts', () => ({
  readInstruments: async (ids: string[]) => ids.map((id) => ({ id })),
}));

const { FinMindLimitError, LIMIT_BREAK } = await import('../../market/finmind.ts');
const { BarRetry } = await import('../../../durable-objects/bar-retry.ts');
const { alarm, methods } = BarRetry as unknown as Retry;

const NOW = Date.parse('2026-12-24T10:00:00Z');
const AFTER_BREAK = NOW + LIMIT_BREAK + 5000;

const createContext = (state: RetryState) => ({
  setAlarm: vi.fn<Context['setAlarm']>(async () => undefined),
  state,
});

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  fillSavedBars.mockReset().mockResolvedValue();
});

it('should set one alarm for all that is added before it goes off', async () => {
  const context = createContext({ symbols: [] });
  await methods.add(context, '2330', false);
  await methods.add(context, '2330', true);
  await methods.add(context, '2330', true);
  expect(context.state).toEqual({ adjusted: ['2330'], symbols: ['2330'] });
  expect(context.setAlarm.mock.calls).toEqual([[AFTER_BREAK]]);
});

it('should fill in one stock an alarm, and go on at once', async () => {
  const context = createContext({ adjusted: ['2317'], symbols: ['2330'] });
  await alarm(context);
  expect(fillSavedBars.mock.calls).toEqual([[{ id: '2330' }, false]]);
  expect(context.setAlarm.mock.calls).toEqual([[NOW]]);
  await alarm(context);
  expect(fillSavedBars).toHaveBeenLastCalledWith({ id: '2317' }, true);
  expect(context.state).toEqual({ adjusted: [], symbols: [] });
  expect(context.setAlarm).toHaveBeenCalledTimes(1);
});

it('should keep the stock and wait when FinMind has no requests left again', async () => {
  // As it was stored before there were adjusted ones.
  const context = createContext({ symbols: ['2330', '2317'] });
  fillSavedBars.mockRejectedValue(new FinMindLimitError());
  await alarm(context);
  expect(context.state.symbols).toEqual(['2330', '2317']);
  expect(context.setAlarm.mock.calls).toEqual([[AFTER_BREAK]]);
});

it('should pass over a stock that fails for another reason', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const context = createContext({ symbols: ['2330', '2317'] });
  fillSavedBars.mockRejectedValueOnce(new Error('down'));
  await alarm(context);
  expect(context.state.symbols).toEqual(['2317']);
});
