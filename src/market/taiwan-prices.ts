import { z } from 'zod';
import { fetchFinMind } from './finmind.ts';
import type { Bar } from './types.ts';

const EARLIEST = '1994-01-01';

const PRICE_ROW = z.object({
  Trading_Volume: z.number(),
  close: z.number(),
  date: z.iso.date(),
  max: z.number(),
  min: z.number(),
  open: z.number(),
});

export type TaiwanPriceRow = z.output<typeof PRICE_ROW>;

/**
 * Daily bars out of FinMind's rows, without the days the stock did not trade. Those come with prices
 * of 0, or adjusted with the last price again and no volume. A day locked at its limit is as flat,
 * but has a volume.
 */
export const readTaiwanPrices = (rows: TaiwanPriceRow[]): Bar[] =>
  rows.flatMap(({ close, date, max: high, min: low, open, Trading_Volume: volume }) => {
    const isRepeated = volume === 0 && open === high && high === low && low === close;
    return open > 0 && close > 0 && !isRepeated
      ? [{ close, high, low, open, time: Date.parse(date), volume }]
      : [];
  });

/**
 * The daily bars of a Taiwan stock, oldest first: as it traded, or adjusted for what was paid out,
 * which takes a paid plan.
 */
export const fetchTaiwanPrices = async (
  code: string,
  { from = EARLIEST, isAdjusted }: { from?: string; isAdjusted: boolean },
): Promise<Bar[]> =>
  readTaiwanPrices(
    await fetchFinMind({
      dataId: code,
      dataset: isAdjusted ? 'TaiwanStockPriceAdj' : 'TaiwanStockPrice',
      from,
      row: PRICE_ROW,
    }),
  );
