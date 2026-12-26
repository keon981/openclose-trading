import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';

const { catchUpDerivatives, queryRows } = vi.hoisted(() => ({
  catchUpDerivatives: vi.fn<() => Promise<boolean>>(),
  queryRows: vi.fn<() => Promise<unknown[]>>(),
}));
vi.mock('void/db', () => ({ asc: vi.fn(), db: {}, eq: vi.fn(), sql: vi.fn() }));
vi.mock('../../server/collection/derivative-jobs.ts', () => ({
  catchUpDerivatives,
  FUTURES_REPORTS: [],
}));
vi.mock('../../server/query.ts', () => ({ queryRows }));

const { loadOptionChain, loadPositionDays } = await import('../../server/derivatives.ts');

beforeEach(() => {
  catchUpDerivatives.mockReset().mockResolvedValue(false);
  queryRows.mockReset();
});

describe('loadPositionDays', () => {
  it('should say when the source has no requests left, along with the days stored', async () => {
    const day = { date: '2026-12-24', dealer: 1, foreign: 2, kind: 'future', trust: 3 };
    catchUpDerivatives.mockResolvedValueOnce(true);
    queryRows.mockResolvedValue([day]);
    expect(await loadPositionDays('TX')).toEqual({ isLimited: true, rows: [day] });
    expect(await loadPositionDays('TX')).toEqual({ isLimited: false, rows: [day] });
  });
});

describe('loadOptionChain', () => {
  const listed = { contract: '202701', date: '2026-12-24', expiresOn: '2027-01-20' };
  const option = { openInterest: 10, openInterestChange: 4, side: 'call', strike: 38000 };

  it('should name the day it is compared to, however long ago', async () => {
    queryRows
      .mockResolvedValueOnce([listed])
      .mockResolvedValueOnce([{ comparedTo: '2026-12-21' }])
      .mockResolvedValueOnce([option]);
    expect(await loadOptionChain()).toMatchObject({
      comparedTo: '2026-12-21',
      date: '2026-12-24',
      strikes: [{ call: { openInterestChange: 4 }, put: null, strike: 38000 }],
    });
  });

  it('should compare the first day known to nothing', async () => {
    queryRows
      .mockResolvedValueOnce([listed])
      .mockResolvedValueOnce([{ comparedTo: null }])
      .mockResolvedValueOnce([{ ...option, openInterestChange: null }]);
    expect(await loadOptionChain()).toMatchObject({ comparedTo: null });
  });
});
