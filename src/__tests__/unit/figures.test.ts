import { expect, it } from 'vite-plus/test';
import { formatBarDate } from '../../panel/figures.ts';

it('should keep the year of a month and leave it out of a day', () => {
  expect(['2025-09', '2026-09'].map(formatBarDate)).toEqual(['2025/09', '2026/09']);
  expect(formatBarDate('2026-12-24')).toBe('12/24');
});
