import { describe, expect, it } from 'vite-plus/test';
import { METRIC_IDS, type StockMetrics } from '../../market/screening.ts';
import { formatBarDate, getMetricTone } from '../../panel/figures.ts';

const NOTHING = Object.fromEntries(METRIC_IDS.map((id) => [id, null])) as StockMetrics;

it('should keep the year of a month and leave it out of a day', () => {
  expect(['2025-09', '2026-09'].map(formatBarDate)).toEqual(['2025/09', '2026/09']);
  expect(formatBarDate('2026-12-24')).toBe('12/24');
});

describe('getMetricTone', () => {
  it('should colour the close by the day change', () => {
    expect(getMetricTone('close', { ...NOTHING, change: 2.66, close: 2120 })).toBe('text-rise');
    expect(getMetricTone('close', { ...NOTHING, change: -1.2, close: 50 })).toBe('text-fall');
  });

  it('should leave a flat or missing change uncoloured', () => {
    expect(getMetricTone('close', { ...NOTHING, change: 0, close: 100 })).toBeUndefined();
    expect(getMetricTone('close', { ...NOTHING, change: null, close: 100 })).toBeUndefined();
  });

  it('should keep signed columns on their own value and leave unsigned columns plain', () => {
    expect(getMetricTone('change', { ...NOTHING, change: 2.66 })).toBe('text-rise');
    expect(getMetricTone('volume', { ...NOTHING, change: 2.66, volume: 14879 })).toBeUndefined();
  });
});
