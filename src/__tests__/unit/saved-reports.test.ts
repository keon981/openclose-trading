import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { FinMindLimitError } from '../../market/finmind.ts';
import { loadReport, refetchReport, type ReportSource } from '../../server/saved-reports.ts';

const { isListed, saved } = vi.hoisted(() => ({
  isListed: vi.fn<() => Promise<boolean>>(),
  saved: [] as { rows: unknown[] }[],
}));
vi.mock('../../server/listed.ts', () => ({ isListed }));
vi.mock('void/db', () => ({
  and: () => undefined,
  db: {
    insert: () => ({
      values: (row: { rows: unknown[] }) => ({
        onConflictDoUpdate: async () => {
          saved[0] = row;
        },
      }),
    }),
    select: () => ({ from: () => ({ where: async () => saved }) }),
  },
  eq: () => undefined,
}));

const fetchRows = vi.fn<(known: number[]) => Promise<number[]>>();
const isCurrent = vi.fn<() => boolean>();
const describeSource = (symbol: string): ReportSource<number> => ({
  fetchRows,
  isCurrent,
  kind: 'test',
  symbol,
});

beforeEach(() => {
  saved.length = 0;
  isListed.mockReset().mockResolvedValue(true);
  isCurrent.mockReset().mockReturnValue(true);
  fetchRows.mockReset().mockResolvedValue([1, 2]);
});

describe('loadReport', () => {
  it('should ask once and go on with what it saved', async () => {
    const answer = { isLimited: false, rows: [1, 2] };
    expect(await loadReport(describeSource('A'))).toEqual(answer);
    expect(await loadReport(describeSource('A'))).toEqual(answer);
    expect(fetchRows).toHaveBeenCalledTimes(1);
    expect(saved[0]).toMatchObject({ kind: 'test', rows: [1, 2], symbol: 'A' });
  });

  it('should give the source what is known once it is out of date', async () => {
    await loadReport(describeSource('B'));
    isCurrent.mockReturnValue(false);
    fetchRows.mockResolvedValue([1, 2, 3]);
    expect((await loadReport(describeSource('B'))).rows).toEqual([1, 2, 3]);
    expect(fetchRows).toHaveBeenLastCalledWith([1, 2]);
  });

  it('should only hold what belongs to no watchlist', async () => {
    isListed.mockResolvedValue(false);
    await loadReport(describeSource('C'));
    expect((await loadReport(describeSource('C'))).rows).toEqual([1, 2]);
    expect(fetchRows).toHaveBeenCalledTimes(1);
    expect(saved).toEqual([]);
  });

  it('should show what is known when the source has no requests left, and say so', async () => {
    await loadReport(describeSource('D'));
    isCurrent.mockReturnValue(false);
    fetchRows.mockRejectedValue(new FinMindLimitError());
    expect(await loadReport(describeSource('D'))).toEqual({ isLimited: true, rows: [1, 2] });
  });

  it('should not count a source that failed as asked, and leave it alone for a minute', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await loadReport(describeSource('G'));
    const before = saved[0];
    isCurrent.mockReturnValue(false);
    fetchRows.mockRejectedValue(new Error('down'));
    const answer = { isLimited: false, rows: [1, 2] };
    expect(await loadReport(describeSource('G'))).toEqual(answer);
    expect(await loadReport(describeSource('G'))).toEqual(answer);
    expect(saved[0]).toBe(before);
    expect(fetchRows).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(60_000);
    await loadReport(describeSource('G'));
    expect(fetchRows).toHaveBeenCalledTimes(3);
    vi.useRealTimers();
  });

  it('should fail with nothing to show', async () => {
    fetchRows.mockRejectedValue(new FinMindLimitError());
    await expect(loadReport(describeSource('E'))).rejects.toBeInstanceOf(FinMindLimitError);
  });
});

describe('refetchReport', () => {
  it('should start over, and leave what is saved when that fails', async () => {
    await loadReport(describeSource('F'));
    fetchRows.mockRejectedValueOnce(new Error('down'));
    await expect(refetchReport(describeSource('F'))).rejects.toThrow('down');
    expect(saved[0].rows).toEqual([1, 2]);

    fetchRows.mockResolvedValue([9]);
    await refetchReport(describeSource('F'));
    expect(fetchRows).toHaveBeenLastCalledWith([]);
    expect(saved[0].rows).toEqual([9]);
  });
});
