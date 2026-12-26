import { describe, expect, it } from 'vite-plus/test';
import { readChipDays, type ChipReports } from '../../market/taiwan-chips.ts';

const flow = (date: string, name: string, buy: number, sell: number) => ({ buy, date, name, sell });
const margin = (date: string, balance: number, short: number) => ({
  MarginPurchaseTodayBalance: balance,
  ShortSaleTodayBalance: short,
  date,
});

const REPORTS: ChipReports = {
  flows: [
    flow('2026-12-22', 'Foreign_Investor', 5000, 2000),
    flow('2026-12-22', 'Investment_Trust', 0, 1500),
    flow('2026-12-22', 'Dealer_self', 1000, 0),
    flow('2026-12-22', 'Dealer_Hedging', 0, 250),
    flow('2026-12-22', 'Foreign_Dealer_Self', 9000, 0),
    flow('2026-12-24', 'Foreign_Investor', 0, 1000),
  ],
  margins: [margin('2026-12-21', 10, 1), margin('2026-12-22', 11, 2)],
};

describe('readChipDays', () => {
  it('should add up the dealers and leave out what belongs to nobody shown', () => {
    const [, day] = readChipDays(REPORTS, { tradingDates: [] });
    expect(day).toEqual({
      date: '2026-12-22',
      dealer: 0.75,
      foreign: 3,
      margin: 11,
      short: 2,
      trust: -1.5,
    });
  });

  it('should take a trading day the reports leave the stock out of for one of zeros', () => {
    const tradingDates = ['2026-12-18', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25'];
    const days = readChipDays(REPORTS, { tradingDates });
    // Neither before the first report nor after the last one: that day's may not be out yet.
    expect(days.map(({ date, foreign }) => [date, foreign])).toEqual([
      ['2026-12-21', null],
      ['2026-12-22', 3],
      ['2026-12-23', 0],
      ['2026-12-24', -1],
    ]);
  });

  it('should know that the reports began earlier when only new days were asked for', () => {
    const [day] = readChipDays(REPORTS, { flowsSince: '2012-05-02', tradingDates: [] });
    expect(day).toMatchObject({ date: '2026-12-21', dealer: 0, foreign: 0, trust: 0 });
  });

  it('should read the dealers of before 2014-12, when they were one', () => {
    const flows = [flow('2014-11-28', 'Dealer', 3000, 1000)];
    expect(readChipDays({ flows, margins: [] }, { tradingDates: [] })).toEqual([
      { date: '2014-11-28', dealer: 2, foreign: 0, margin: null, short: null, trust: 0 },
    ]);
  });

  it('should have nothing without reports', () => {
    const none = { flows: [], margins: [] };
    expect(readChipDays(none, { tradingDates: ['2026-12-24'] })).toEqual([]);
  });
});
