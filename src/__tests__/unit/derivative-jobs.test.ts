import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  fetchFuturesPrices,
  fetchInstitutionPositions,
  fetchLargeTraders,
} from '../../market/derivatives.ts';

const store = vi.hoisted(() => ({
  collected: new Map<string, { collectedAt: number; date: string }>(),
}));

vi.mock('void/db', () => ({ db: {}, lt: vi.fn(), sql: vi.fn() }));
vi.mock('void/env', () => ({ env: {} }));
vi.mock('../../market/derivatives.ts', () => ({
  fetchFuturesPrices: vi.fn(),
  fetchInstitutionPositions: vi.fn(),
  fetchLargeTraders: vi.fn(),
  OPTION_PRODUCT: 'TXO',
}));
vi.mock('../../server/collection/jobs.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../server/collection/jobs.ts')>()),
  findDueDate: async () => '2026-12-24',
  findLastCollection: async (report: string) => store.collected.get(report),
  saveReport: async ({ date, report }: { date: string; report: string }) => {
    store.collected.set(report, { collectedAt: Date.now(), date });
  },
}));

const askFutures = vi.mocked(fetchFuturesPrices);
const askPositions = vi.mocked(fetchInstitutionPositions);
const askTraders = vi.mocked(fetchLargeTraders);
const toPrice = (date: string) => ({
  close: 1,
  contract: '202701',
  date,
  high: 1,
  low: 1,
  open: 1,
  openInterest: 1,
  product: 'TX',
  session: 'day' as const,
  settlement: 1,
  volume: 1,
});

/** Afresh for each test, since what was asked for lately is remembered. */
const loadCatchUp = async () => {
  vi.resetModules();
  return (await import('../../server/collection/derivative-jobs.ts')).catchUpDerivatives;
};

describe('catchUpDerivatives', () => {
  beforeEach(() => {
    store.collected.clear();
    store.collected.set('futures-TX', { collectedAt: Date.now(), date: '2026-12-22' });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    askFutures.mockReset();
    askPositions.mockReset();
    askTraders.mockReset();
  });

  it('should ask for the days missing, once for two views that open together', async () => {
    const catchUp = await loadCatchUp();
    askFutures.mockResolvedValue([toPrice('2026-12-23'), toPrice('2026-12-24')]);
    expect(await Promise.all([catchUp('futures-TX'), catchUp('futures-TX')])).toEqual([
      false,
      false,
    ]);
    expect(askFutures).toHaveBeenCalledExactlyOnceWith('TX', '2026-12-23', '2027-12-24');
    expect(store.collected.get('futures-TX')?.date).toBe('2026-12-24');
  });

  it('should not ask when nothing is missing', async () => {
    const catchUp = await loadCatchUp();
    store.collected.set('futures-TX', { collectedAt: Date.now(), date: '2026-12-24' });
    await catchUp('futures-TX');
    expect(askFutures).not.toHaveBeenCalled();
  });

  it('should read again for the night what has one, and nothing else', async () => {
    const catchUp = await loadCatchUp();
    const collectedAt = Date.now() - 7 * 3_600_000;
    store.collected.set('futures-TX', { collectedAt, date: '2026-12-24' });
    store.collected.set('positions-TX', { collectedAt, date: '2026-12-24' });
    askFutures.mockResolvedValue([]);
    await catchUp('futures-TX', 'positions-TX');
    expect(askFutures).toHaveBeenCalledTimes(1);
    expect(askPositions).not.toHaveBeenCalled();
  });

  it('should still ask for the days missing of the positions', async () => {
    const catchUp = await loadCatchUp();
    store.collected.set('positions-TX', { collectedAt: Date.now(), date: '2026-12-23' });
    askPositions.mockResolvedValue([]);
    await catchUp('positions-TX');
    expect(askPositions).toHaveBeenCalledExactlyOnceWith('TX', '2026-12-24', '2027-12-24');
  });

  it('should leave a report that is not out yet alone for a while', async () => {
    const catchUp = await loadCatchUp();
    askFutures.mockResolvedValue([toPrice('2026-12-23')]);
    await catchUp('futures-TX');
    await catchUp('futures-TX');
    expect(askFutures).toHaveBeenCalledTimes(1);
    expect(store.collected.get('futures-TX')?.date).toBe('2026-12-23');
  });

  it('should say when the source has no requests left, and ask the next time', async () => {
    const catchUp = await loadCatchUp();
    const { FinMindLimitError } = await import('../../market/finmind.ts');
    askFutures.mockRejectedValueOnce(new FinMindLimitError());
    askFutures.mockResolvedValueOnce([toPrice('2026-12-24')]);
    expect(await catchUp('futures-TX')).toBe(true);
    expect(await catchUp('futures-TX')).toBe(false);
    expect(askFutures).toHaveBeenCalledTimes(2);
  });

  it('should keep the other reports going when one fails', async () => {
    const catchUp = await loadCatchUp();
    askTraders.mockRejectedValue(new Error('no answer'));
    askFutures.mockResolvedValue([toPrice('2026-12-24')]);
    expect(await catchUp('large-traders', 'futures-TX')).toBe(false);
    expect(store.collected.get('futures-TX')?.date).toBe('2026-12-24');
    expect(askTraders).toHaveBeenCalledTimes(1);
  });
});
