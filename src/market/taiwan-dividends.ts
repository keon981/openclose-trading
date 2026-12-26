import { z } from 'zod';
import type { DividendEvent, MarketEvent } from './events.ts';
import { sortEvents } from './events.ts';
import { fetchFinMind } from './finmind.ts';

/** Stock dividends are given in dollars of this par value. */
const PAR_VALUE = 10;
const EARLIEST = '2000-01-01';

const DIVIDEND_ROW = z.object({
  AnnouncementDate: z.string(),
  CashDividendPaymentDate: z.string(),
  CashEarningsDistribution: z.number(),
  CashExDividendTradingDate: z.string(),
  CashStatutorySurplus: z.number(),
  StockEarningsDistribution: z.number(),
  StockExDividendTradingDate: z.string(),
  StockStatutorySurplus: z.number(),
  /** What it is paid for, as `115年第2季`. */
  year: z.string(),
});

export type TaiwanDividendRow = z.output<typeof DIVIDEND_ROW>;

const getOpeningTime = (date: string): number => Date.parse(`${date}T09:00:00+08:00`);

/** One event for each day the shares started to trade without their dividend. */
export const readTaiwanDividends = (rows: TaiwanDividendRow[]): DividendEvent[] => {
  const byDate = new Map<string, DividendEvent>();
  const getEvent = (date: string): DividendEvent => {
    const event = byDate.get(date) ?? {
      cash: 0,
      kind: 'dividend',
      paidOn: null,
      stock: 0,
      time: getOpeningTime(date),
    };
    byDate.set(date, event);
    return event;
  };

  for (const row of rows) {
    const cash = row.CashEarningsDistribution + row.CashStatutorySurplus;
    const stock = row.StockEarningsDistribution + row.StockStatutorySurplus;
    if (cash > 0 && row.CashExDividendTradingDate) {
      const event = getEvent(row.CashExDividendTradingDate);
      event.cash = (event.cash ?? 0) + cash;
      event.paidOn = row.CashDividendPaymentDate || null;
    }
    if (stock > 0 && row.StockExDividendTradingDate) {
      getEvent(row.StockExDividendTradingDate).stock += stock / PAR_VALUE;
    }
  }
  return [...byDate.values()];
};

/** Oldest first. */
export const fetchDividendRows = (code: string): Promise<TaiwanDividendRow[]> =>
  fetchFinMind({ dataId: code, dataset: 'TaiwanStockDividend', from: EARLIEST, row: DIVIDEND_ROW });

/**
 * Puts the official dividends in the place of the ones another source gave. That source counts a
 * stock dividend as a split, and may know of a dividend that is not official yet.
 */
export const replaceDividends = (
  events: MarketEvent[],
  official: DividendEvent[],
): MarketEvent[] => {
  const stockDays = new Set(official.flatMap(({ stock, time }) => (stock > 0 ? [time] : [])));
  const newest = Math.max(0, ...official.map(({ time }) => time));
  const others = events.filter((event) => {
    switch (event.kind) {
      case 'dividend':
        return event.cash === null && event.time > newest;
      case 'earnings':
        return true;
      case 'split':
        return !stockDays.has(event.time);
    }
  });
  return sortEvents([...others, ...official]);
};
