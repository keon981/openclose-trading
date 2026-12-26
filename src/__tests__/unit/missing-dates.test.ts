import { describe, expect, it, vi } from 'vite-plus/test';
import { findMissingDates } from '../../server/collection/exchange-jobs.ts';

vi.mock('void/db', () => ({ db: {}, sql: () => undefined }));

/** Up to Thursday 2026-12-24. */
const find = (rowCounts: [string, number][], count = 4, last = '2026-12-24') =>
  findMissingDates(new Map(rowCounts), { count, last });

describe('findMissingDates', () => {
  it('should ask for the newest days first and pass over weekends', () => {
    expect(find([], 5)).toEqual([
      '2026-12-24',
      '2026-12-23',
      '2026-12-22',
      '2026-12-21',
      '2026-12-18',
    ]);
  });

  it('should leave out what is in, wherever the gaps are', () => {
    const known: [string, number][] = [
      ['2026-12-23', 1000],
      ['2026-12-21', 1000],
    ];
    expect(find(known)).toEqual(['2026-12-24', '2026-12-22']);
  });

  it('should reach one day further back for each holiday', () => {
    expect(find([['2026-12-25', 0]], 2, '2026-12-25')).toEqual(['2026-12-24', '2026-12-23']);
    expect(find([['2026-12-24', 0]], 1)).toEqual(['2026-12-23']);
  });

  it('should owe nothing once every day is in', () => {
    const days = ['2026-12-24', '2026-12-23', '2026-12-22', '2026-12-21'];
    expect(find(days.map((date) => [date, 1]))).toEqual([]);
  });
});
