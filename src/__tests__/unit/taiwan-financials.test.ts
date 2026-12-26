import { describe, expect, it, vi } from 'vite-plus/test';
import {
  arrangeStatement,
  compareRevenues,
  isPerShare,
  nameItem,
} from '../../market/financial-figures.ts';
import {
  readStatementItems,
  type StatementItem,
  type StatementRow,
} from '../../market/taiwan-financials.ts';

vi.mock('void/env', () => ({ env: {} }));

const toRow = (type: string, value: number, date = '2026-09-30', name = type): StatementRow => ({
  date,
  origin_name: name,
  type,
  value,
});

const toItem = (id: string, values: Record<string, number>): StatementItem => ({
  id,
  name: id,
  values,
});

describe('readStatementItems', () => {
  it('should gather the quarters of a line under its newest name', () => {
    const items = readStatementItems([
      toRow('Revenue', 1, '2026-06-30', '營業收入合計'),
      toRow('Revenue', 2, '2026-09-30', '營業收入'),
    ]);
    expect(items).toEqual([
      { id: 'Revenue', name: '營業收入', values: { '2026-06-30': 1, '2026-09-30': 2 } },
    ]);
  });

  it('should leave out the shares of the total', () => {
    expect(readStatementItems([toRow('Inventories', 5), toRow('Inventories_per', 0.4)])).toEqual([
      toItem('Inventories', { '2026-09-30': 5 }),
    ]);
  });

  it('should take a line that comes under two names once', () => {
    const items = readStatementItems([
      toRow('NetCashInflowFromOperatingActivities', 3, '2026-06-30'),
      toRow('CashFlowsFromOperatingActivities', 7),
      toRow('NetCashInflowFromOperatingActivities', 7),
    ]);
    expect(items).toEqual([
      toItem('CashFlowsFromOperatingActivities', { '2026-06-30': 3, '2026-09-30': 7 }),
    ]);
  });
});

describe('arrangeStatement', () => {
  it('should put the lines in reading order, and those it does not know last', () => {
    const { items } = arrangeStatement(
      ['EPS', '保險其他營業成本', 'TAX', 'Revenue'].map((id) => toItem(id, { '2026-09-30': 1 })),
      { count: 4, kind: 'income' },
    );
    expect(items.map(({ id }) => id)).toEqual(['Revenue', 'TAX', 'EPS', '保險其他營業成本']);
  });

  it('should show the newest quarters first, without the lines that are empty in them', () => {
    const { items, quarters } = arrangeStatement(
      [
        toItem('TotalAssets', { '2026-03-31': 1, '2026-06-30': 2, '2026-09-30': 3 }),
        toItem('Inventories', { '2026-03-31': 1 }),
        toItem('TreasuryShares', { '2026-09-30': 0 }),
      ],
      { count: 2, kind: 'balance' },
    );
    expect(quarters).toEqual(['2026-09-30', '2026-06-30']);
    expect(items.map(({ id }) => id)).toEqual(['TotalAssets']);
  });
});

describe('compareRevenues', () => {
  it('should compare with the month before, the year before and the year so far', () => {
    const [, , , last] = compareRevenues([
      { month: '2025-01', revenue: 100 },
      { month: '2025-02', revenue: 100 },
      { month: '2026-01', revenue: 150 },
      { month: '2026-02', revenue: 120 },
    ]);
    expect(last.cumulative).toBe(270);
    expect(last.cumulativeGrowth).toBeCloseTo(35);
    expect(last.monthGrowth).toBeCloseTo(-20);
    expect(last.yearGrowth).toBeCloseTo(20);
  });

  it('should keep the sign of a change from a negative month', () => {
    const [, rise, fall] = compareRevenues([
      { month: '2026-02', revenue: -100 },
      { month: '2026-03', revenue: 50 },
      { month: '2026-04', revenue: -25 },
    ]);
    expect(rise.monthGrowth).toBeCloseTo(150);
    expect(fall.monthGrowth).toBeCloseTo(-150);
    const [, worse] = compareRevenues([
      { month: '2026-02', revenue: -100 },
      { month: '2026-03', revenue: -150 },
    ]);
    expect(worse.monthGrowth).toBeCloseTo(-50);
  });

  it('should not compare with a month it does not know', () => {
    expect(compareRevenues([{ month: '2026-03', revenue: 5 }])).toEqual([
      {
        cumulative: null,
        cumulativeGrowth: null,
        month: '2026-03',
        monthGrowth: null,
        revenue: 5,
        yearGrowth: null,
      },
    ]);
  });
});

describe('isPerShare', () => {
  it('should tell the lines in dollars a share from the amounts', () => {
    expect(isPerShare({ id: 'EPS', name: '基本每股盈餘' })).toBe(true);
    expect(isPerShare({ id: 'DilutedEPS', name: '稀釋每股盈餘' })).toBe(true);
    expect(isPerShare({ id: 'Revenue', name: '營業收入' })).toBe(false);
    expect(
      isPerShare({
        id: 'EffectOfExchangeRateChangesOnCashAndCashEquivalents',
        name: '匯率變動對現金及約當現金之影響',
      }),
    ).toBe(false);
  });
});

describe('nameItem', () => {
  it('should give the unit of a line in dollars a share once', () => {
    expect(nameItem({ id: 'EPS', name: '基本每股盈餘' })).toBe('基本每股盈餘（元）');
    expect(nameItem({ id: 'EPS', name: '基本每股盈餘（元）' })).toBe('基本每股盈餘（元）');
    expect(nameItem({ id: 'Revenue', name: '營業收入' })).toBe('營業收入');
  });
});
