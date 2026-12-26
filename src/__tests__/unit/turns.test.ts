import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { takeTurn } from '../../server/turns.ts';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const createWork = () => {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { finish: resolve, run: vi.fn(() => promise) };
};

it('should run what has the same name one at a time', async () => {
  const [first, second] = [createWork(), createWork()];
  const turn = takeTurn('a', first.run);
  void takeTurn('a', second.run);
  await vi.advanceTimersByTimeAsync(1000);
  expect(second.run).not.toHaveBeenCalled();
  first.finish();
  await turn;
  await vi.advanceTimersByTimeAsync(50);
  expect(second.run).toHaveBeenCalledTimes(1);
  second.finish();
});

it('should not end the turn of another when it took too long', async () => {
  const [slow, next, last] = [createWork(), createWork(), createWork()];
  const turn = takeTurn('b', slow.run);
  const nextTurn = takeTurn('b', next.run);
  await vi.advanceTimersByTimeAsync(10_050);
  expect(next.run).toHaveBeenCalledTimes(1);

  slow.finish();
  await turn;
  void takeTurn('b', last.run);
  await vi.advanceTimersByTimeAsync(1000);
  expect(last.run).not.toHaveBeenCalled();

  next.finish();
  await nextTurn;
  await vi.advanceTimersByTimeAsync(50);
  expect(last.run).toHaveBeenCalledTimes(1);
  last.finish();
});
