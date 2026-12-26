import { describe, expect, it } from 'vite-plus/test';
import { describeUpcoming, toChartMark } from '../../chart/event-texts.ts';
import type { DividendEvent, EarningsEvent, MarketEvent } from '../../market/events.ts';
import {
  readTaiwanDividends,
  replaceDividends,
  type TaiwanDividendRow,
} from '../../market/taiwan-dividends.ts';
import { readYahooEvents } from '../../market/yahoo-events.ts';

const TAIWAN = { currency: 'TWD', market: 'tw', timeZone: 'Asia/Taipei' } as const;
const US = { currency: 'USD', market: 'us', timeZone: 'America/New_York' } as const;
const NOW = Date.parse('2026-12-25T06:00:00Z');

const toRow = (row: Partial<TaiwanDividendRow>): TaiwanDividendRow => ({
  AnnouncementDate: '',
  CashDividendPaymentDate: '',
  CashEarningsDistribution: 0,
  CashExDividendTradingDate: '',
  CashStatutorySurplus: 0,
  StockEarningsDistribution: 0,
  StockExDividendTradingDate: '',
  StockStatutorySurplus: 0,
  year: '',
  ...row,
});

const toDividend = (event: Partial<DividendEvent>): DividendEvent => ({
  cash: 7,
  kind: 'dividend',
  paidOn: null,
  stock: 0,
  time: 0,
  ...event,
});

const toEarnings = (event: Partial<EarningsEvent>): EarningsEvent => ({
  actual: 29.43,
  estimate: 28.45,
  isDateEstimated: false,
  kind: 'earnings',
  quarter: '2026 Q3',
  time: 0,
  ...event,
});

describe('readTaiwanDividends', () => {
  it('joins the cash and the shares given up on the same day', () => {
    const [event] = readTaiwanDividends([
      toRow({
        CashDividendPaymentDate: '2026-08-07',
        CashEarningsDistribution: 3,
        CashExDividendTradingDate: '2026-07-17',
        CashStatutorySurplus: 1,
        StockEarningsDistribution: 1.5,
        StockExDividendTradingDate: '2026-07-17',
      }),
    ]);
    expect(event).toEqual({
      cash: 4,
      kind: 'dividend',
      paidOn: '2026-08-07',
      stock: 0.15,
      time: Date.parse('2026-07-17T01:00:00Z'),
    });
  });

  it('keeps cash and shares apart when their days differ', () => {
    const events = readTaiwanDividends([
      toRow({
        CashEarningsDistribution: 2,
        CashExDividendTradingDate: '2025-07-01',
        StockEarningsDistribution: 0.5,
        StockExDividendTradingDate: '2025-09-25',
      }),
    ]);
    expect(events.map(({ cash, stock }) => [cash, stock])).toEqual([
      [2, 0],
      [0, 0.05],
    ]);
  });

  it('leaves out a row about new shares sold, which pays nothing', () => {
    expect(readTaiwanDividends([toRow({ StockExDividendTradingDate: '2026-08-12' })])).toEqual([]);
  });
});

describe('replaceDividends', () => {
  const day = (date: string): number => Date.parse(`${date}T01:00:00Z`);

  it('drops the split another source made of a stock dividend, but keeps real ones', () => {
    const events: MarketEvent[] = [
      { kind: 'split', ratio: 1.05, time: day('2024-09-09') },
      { kind: 'split', ratio: 4, time: day('2025-06-11') },
      toDividend({ cash: 1.9, time: day('2024-09-09') }),
    ];
    const official = [toDividend({ cash: 2, stock: 0.05, time: day('2024-09-09') })];
    expect(replaceDividends(events, official)).toEqual([official[0], events[1]]);
  });

  it('keeps a dividend that has a date but is not official yet', () => {
    const expected = toDividend({ cash: null, time: day('2027-03-11') });
    const official = [toDividend({ time: day('2026-12-10') })];
    expect(replaceDividends([expected], official)).toEqual([official[0], expected]);
  });

  it('drops that date once the dividend is official', () => {
    const expected = toDividend({ cash: null, time: Date.parse('2026-12-29T00:00:00Z') });
    const official = [toDividend({ time: day('2026-12-29') })];
    expect(replaceDividends([expected], official)).toEqual(official);
  });
});

describe('readYahooEvents', () => {
  const split = { date: new Date('2020-08-31T13:30:00Z'), denominator: 1, numerator: 4 };

  it('gives a dividend as it was paid, before the splits after it', () => {
    const events = readYahooEvents(
      {
        dividends: [
          { amount: 0.82, date: new Date('2020-08-07T13:30:00Z') },
          { amount: 0.205, date: new Date('2020-11-06T14:30:00Z') },
        ],
        splits: [{ ...split, splitRatio: '4:1' }],
      },
      {},
      NOW,
    );
    expect(events.map((event) => (event.kind === 'dividend' ? event.cash : event.kind))).toEqual([
      3.28,
      'split',
      0.205,
    ]);
  });

  it('adds what is still to come, and leaves out dates that have passed', () => {
    const summary = {
      calendarEvents: {
        earnings: {
          earningsDate: [new Date('2027-01-28T21:00:00Z')],
          isEarningsDateEstimate: true,
        },
        exDividendDate: new Date('2026-11-12T00:00:00Z'),
      },
    };
    expect(readYahooEvents(undefined, summary, NOW)).toEqual([
      {
        actual: null,
        estimate: null,
        isDateEstimated: true,
        kind: 'earnings',
        quarter: null,
        time: Date.parse('2027-01-28T21:00:00Z'),
      },
    ]);
  });

  it('reads a report without an estimate, and skips one without a date', () => {
    const summary = {
      earnings: {
        earningsChart: {
          quarterly: [
            { actual: 1, calendarQuarter: '2Q2026' },
            { actual: 3.18, calendarQuarter: '3Q2026', reportedDate: new Date(NOW - 1) },
          ],
        },
      },
    };
    expect(readYahooEvents(undefined, summary, NOW)).toEqual([
      toEarnings({ actual: 3.18, estimate: null, time: NOW - 1 }),
    ]);
  });
});

describe('toChartMark', () => {
  it.each([
    [toDividend({ paidOn: '2027-01-07' }), '除息', '現金股利 7 元，2027/01/07 發放'],
    [toDividend({ cash: 4, stock: 0.15 }), '除權息', '現金股利 4 元，每千股配 150 股'],
    [toDividend({ cash: 0, stock: 0.05 }), '除權', '每千股配 50 股'],
    [toEarnings({}), '2026 Q3 財報', 'EPS 29.43，預估 28.45（+3.4%）'],
    [toEarnings({ estimate: null }), '2026 Q3 財報', 'EPS 29.43'],
    [{ kind: 'split', ratio: 4, time: 0 } as const, '分割', '1 股變 4 股'],
    [{ kind: 'split', ratio: 0.9, time: 0 } as const, '減資', '1 股變 0.9 股'],
  ])('describes %j', (event, title, text) => {
    expect(toChartMark(event, TAIWAN)).toMatchObject({ kind: event.kind, text, title });
  });

  it('names the currency and the merging of shares outside Taiwan', () => {
    expect(toChartMark(toDividend({ cash: 0.27 }), US).text).toBe('現金股利 0.27 美元');
    expect(toChartMark({ kind: 'split', ratio: 0.1, time: 0 }, US).title).toBe('反向分割');
  });
});

describe('describeUpcoming', () => {
  const dividend = toDividend({ cash: 6, time: Date.parse('2026-12-29T01:00:00Z') });
  const report = toEarnings({ isDateEstimated: true, time: Date.parse('2027-01-28T21:00:00Z') });

  it('names the next of each kind, on the local date', () => {
    expect(describeUpcoming([dividend, report], US, NOW)).toBe(
      '除息 12/28 現金股利 6 美元 · 財報 1/28（預估）',
    );
  });

  it('gives only the date of a dividend not announced yet', () => {
    expect(describeUpcoming([{ ...dividend, cash: null }], TAIWAN, NOW)).toBe('除息 12/29');
  });

  it('is empty when nothing is to come', () => {
    expect(describeUpcoming([toDividend({})], TAIWAN, NOW)).toBe('');
  });
});
