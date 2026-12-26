import { describe, expect, it, vi } from 'vite-plus/test';
import { getCheckWait, hasEnded } from '../../panel/use-screening.ts';

vi.mock('void/client', () => ({ fetch: async () => undefined }));

const createStatus = (isRunning: boolean) => ({
  days: 250,
  done: 0,
  failure: null,
  isRunning,
  total: 0,
});

describe('getCheckWait', () => {
  it('should double with each failure, up to a minute', () => {
    expect([0, 1, 2, 5, 50].map(getCheckWait)).toEqual([3000, 6000, 12_000, 60_000, 60_000]);
  });
});

describe('hasEnded', () => {
  it('should tell the end of a run from there having been none', () => {
    expect(hasEnded(createStatus(true), createStatus(false))).toBe(true);
    expect(hasEnded(createStatus(true), createStatus(true))).toBe(false);
    expect(hasEnded(createStatus(false), createStatus(false))).toBe(false);
    expect(hasEnded(undefined, createStatus(false))).toBe(false);
  });
});
