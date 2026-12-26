import { expect, it } from 'vite-plus/test';
import { readTaiwanPrices, type TaiwanPriceRow } from '../../market/taiwan-prices.ts';

const createRow = (prices: number[], volume: number): TaiwanPriceRow => {
  const [open, max, min, close] = prices;
  return { Trading_Volume: volume, close, date: '2026-12-24', max, min, open };
};

it('should read a day of trading', () => {
  expect(readTaiwanPrices([createRow([10, 12, 9, 11], 5000)])).toEqual([
    { close: 11, high: 12, low: 9, open: 10, time: Date.parse('2026-12-24'), volume: 5000 },
  ]);
});

it.each([
  ['prices of 0', [0, 0, 0, 0], 0],
  ['prices of 0 and only odd lots', [0, 0, 0, 0], 28],
  ['the last price again and no volume', [11, 11, 11, 11], 0],
])('should leave out a day with %s', (_, prices, volume) => {
  expect(readTaiwanPrices([createRow(prices, volume)])).toEqual([]);
});

it.each([
  ['locked at its limit', [11, 11, 11, 11], 1000],
  ['whose prices moved, without a volume', [10, 12, 9, 11], 0],
])('should keep a day %s', (_, prices, volume) => {
  expect(readTaiwanPrices([createRow(prices, volume)])).toHaveLength(1);
});
