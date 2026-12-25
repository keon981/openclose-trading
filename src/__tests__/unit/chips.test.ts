import { describe, expect, test } from 'vite-plus/test';
import { groupChipDays, type ChipDay } from '../../market/chips.ts';

const createDay = (date: string): ChipDay => ({
  date,
  dealer: 1,
  foreign: 2,
  margin: 3,
  short: 4,
  trust: 5,
});

const DAYS = ['2026-11-30', '2026-12-01', '2026-12-04', '2026-12-07'].map(createDay);

const getDates = (groups: Map<number, ChipDay[]>, bar: string): string[] | undefined =>
  groups.get(Date.parse(bar))?.map(({ date }) => date);

describe('groupChipDays', () => {
  test('gives each day a group of its own on a daily chart', () => {
    const groups = groupChipDays(DAYS, '1d');
    expect(groups.size).toBe(4);
    expect(getDates(groups, '2026-12-04')).toEqual(['2026-12-04']);
  });

  test('gathers a week under its Monday, across a change of month', () => {
    const groups = groupChipDays(DAYS, '1w');
    expect(getDates(groups, '2026-11-30')).toEqual(['2026-11-30', '2026-12-01', '2026-12-04']);
    expect(getDates(groups, '2026-12-07')).toEqual(['2026-12-07']);
  });

  test('gathers a month under its first day', () => {
    const groups = groupChipDays(DAYS, '1M');
    expect(getDates(groups, '2026-11-01')).toEqual(['2026-11-30']);
    expect(getDates(groups, '2026-12-01')).toEqual(['2026-12-01', '2026-12-04', '2026-12-07']);
  });

  test('keeps the days apart on an intraday chart, whose bars are looked up by date', () => {
    expect(groupChipDays(DAYS, '5m').size).toBe(4);
  });

  test('has no groups without days', () => {
    expect(groupChipDays([], '1w').size).toBe(0);
  });
});
