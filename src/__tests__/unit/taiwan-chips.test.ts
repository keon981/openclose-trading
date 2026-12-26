import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { ChipDay } from '../../market/chips.ts';
import type { ChipReports } from '../../market/taiwan-chips.ts';
import type { Instrument } from '../../market/types.ts';
import type { ReportSource } from '../../server/saved-reports.ts';

const fetchChipReports = vi.hoisted(() =>
  vi.fn<(code: string, from: string) => Promise<ChipReports>>(),
);
vi.mock('../../market/taiwan-chips.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchChipReports,
}));
/** The days each symbol has bars of. */
const traded = vi.hoisted(() => new Map<string, string[]>());
const loadDailyBars = vi.hoisted(() =>
  vi.fn(async ({ instrument }: { countBack: number; instrument: Instrument }) => ({
    bars: (traded.get(instrument.id) ?? []).map((date) => ({ time: Date.parse(date) })),
  })),
);
vi.mock('../../server/daily-bars.ts', () => ({ loadDailyBars }));
/** What is known of the stock before it is brought up to date. */
const known = vi.hoisted(() => ({ rows: [] as unknown[] }));
vi.mock('../../server/saved-reports.ts', () => ({
  loadReport: async ({ fetchRows }: ReportSource<unknown>) => ({
    isLimited: false,
    rows: await fetchRows(known.rows),
  }),
}));
vi.mock('void/db', () => ({ db: {}, sql: vi.fn() }));

const { readChipDays } = await import('../../market/taiwan-chips.ts');
const { loadChipDays } = await import('../../server/chips.ts');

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

describe('loadChipDays', () => {
  const MARKET = [
    '2026-12-17',
    '2026-12-18',
    '2026-12-21',
    '2026-12-22',
    '2026-12-23',
    '2026-12-24',
  ];
  const STOCK: Instrument = {
    currency: 'TWD',
    delayMinutes: 20,
    exchange: 'TPEx',
    id: '6236',
    market: 'tw',
    minTick: 0.01,
    name: '中湛',
    sourceSymbol: '6236.TWO',
    timeZone: 'Asia/Taipei',
    type: 'stock',
  };
  const toDay = (date: string, foreign: number | null, balance: number | null = null): ChipDay => ({
    date,
    dealer: foreign === null ? null : 0,
    foreign,
    margin: balance,
    short: balance === null ? null : 0,
    trust: foreign === null ? null : 0,
  });
  const read = async () =>
    (await loadChipDays(STOCK)).rows.map(({ date, foreign, margin: balance }) => [
      date.slice(5),
      foreign,
      balance,
    ]);

  beforeEach(() => {
    vi.useFakeTimers({ now: Date.parse('2026-12-24T14:00:00+08:00'), toFake: ['Date'] });
    traded.clear();
    traded.set('^TWII', MARKET);
    known.rows = [];
    loadDailyBars.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('should count the days the market was open and the stock did not trade', async () => {
    traded.set('6236', ['2026-12-17', '2026-12-22']);
    fetchChipReports.mockResolvedValue({
      flows: [
        flow('2026-12-17', 'Foreign_Investor', 1000, 0),
        flow('2026-12-22', 'Foreign_Investor', 2000, 0),
      ],
      margins: [],
    });
    // Up to yesterday: whether anything is reported of today is not known yet.
    expect(await read()).toEqual([
      ['12-17', 1, null],
      ['12-18', 0, null],
      ['12-21', 0, null],
      ['12-22', 2, null],
      ['12-23', 0, null],
    ]);
  });

  it('should end with the margin report for a stock that is in it', async () => {
    fetchChipReports.mockResolvedValue({
      flows: [flow('2026-12-18', 'Foreign_Investor', 1000, 0)],
      margins: ['2026-12-18', '2026-12-21'].map((date) => margin(date, 7, 0)),
    });
    expect(await read()).toEqual([
      ['12-18', 1, 7],
      ['12-21', 0, 7],
    ]);
  });

  it('should fill the days up to the first new report, and those without any', async () => {
    known.rows = [toDay('2026-12-17', 5)];
    fetchChipReports.mockResolvedValue({
      flows: [flow('2026-12-22', 'Foreign_Investor', 2000, 0)],
      margins: [],
    });
    const days = [
      ['12-17', 5, null],
      ['12-18', 0, null],
      ['12-21', 0, null],
      ['12-22', 2, null],
      ['12-23', 0, null],
    ];
    expect(await read()).toEqual(days);

    fetchChipReports.mockResolvedValue({ flows: [], margins: [] });
    expect(await read()).toEqual(days.with(3, ['12-22', 0, null]));
    // The index is only asked for the days since those read again.
    expect(loadDailyBars.mock.lastCall?.[0]).toMatchObject({
      countBack: 18,
      instrument: { id: '^TWII' },
    });
  });

  it('should not take the days from before the reports on the institutions for zeros', async () => {
    known.rows = [toDay('2026-12-17', null, 7)];
    fetchChipReports.mockResolvedValue({
      flows: [flow('2026-12-22', 'Foreign_Investor', 2000, 0)],
      margins: [],
    });
    expect(await read()).toEqual([
      ['12-17', null, 7],
      ['12-18', null, null],
      ['12-21', null, null],
      ['12-22', 2, null],
      ['12-23', 0, null],
    ]);
  });

  it('should make up no zeros for a stock that is only in the margin report', async () => {
    known.rows = [toDay('2026-12-17', null, 7)];
    fetchChipReports.mockResolvedValue({ flows: [], margins: [margin('2026-12-22', 8, 0)] });
    const { rows } = await loadChipDays(STOCK);
    expect(rows.map(({ date }) => date.slice(5))).toEqual(['12-17', '12-18', '12-21', '12-22']);
    expect(
      rows.every((day) => [day.dealer, day.foreign, day.trust].every((net) => net === null)),
    ).toBe(true);
  });

  it('should go by the bars of the stock from before those of the index', async () => {
    traded.set('6236', ['2009-12-01', '2009-12-02', '2009-12-03']);
    fetchChipReports.mockResolvedValue({
      flows: [],
      margins: ['2009-12-01', '2009-12-03'].map((date) => margin(date, 7, 0)),
    });
    expect((await read()).map(([date]) => date)).toEqual(['12-01', '12-02', '12-03']);
  });

  it('should have nothing of a stock on no report', async () => {
    fetchChipReports.mockResolvedValue({ flows: [], margins: [] });
    expect(await read()).toEqual([]);
  });
});
