import { describe, expect, it } from 'vite-plus/test';
import {
  expectsPrices,
  getMinutesPerDay,
  getTradingDate,
  isInSession,
  isNewestBarComplete,
  isTaiwanFuturesClosed,
} from '../../market/sessions.ts';

const TAIWAN = { market: 'tw', timeZone: 'Asia/Taipei' } as const;
const NEW_YORK = { market: 'us', timeZone: 'America/New_York' } as const;
const CHICAGO = { market: 'us', timeZone: 'America/Chicago' } as const;
const FUTURES = { market: 'futures', timeZone: 'America/New_York' } as const;
const TAIFEX = { market: 'taifex', sourceSymbol: 'TX', timeZone: 'Asia/Taipei' } as const;
const TAIFEX_DAY = { ...TAIFEX, sourceSymbol: 'TX:day' };
const CRYPTO = { market: 'crypto', timeZone: 'UTC' } as const;

describe('isInSession', () => {
  it('should open Taiwan at 09:00 and close it at 13:30', () => {
    expect(isInSession(TAIWAN, Date.parse('2026-12-24T08:59:00+08:00'))).toBe(false);
    expect(isInSession(TAIWAN, Date.parse('2026-12-24T09:00:00+08:00'))).toBe(true);
    expect(isInSession(TAIWAN, Date.parse('2026-12-24T13:29:00+08:00'))).toBe(true);
    expect(isInSession(TAIWAN, Date.parse('2026-12-24T13:30:00+08:00'))).toBe(false);
  });

  it('should follow the summer time of New York', () => {
    expect(isInSession(NEW_YORK, Date.parse('2026-07-01T13:30:00Z'))).toBe(true);
    expect(isInSession(NEW_YORK, Date.parse('2026-12-01T13:30:00Z'))).toBe(false);
    expect(isInSession(NEW_YORK, Date.parse('2026-12-01T14:30:00Z'))).toBe(true);
  });

  it('should run a futures session past midnight, from Sunday to Friday evening', () => {
    expect(isInSession(FUTURES, Date.parse('2026-12-20T17:59:00-05:00'))).toBe(false);
    expect(isInSession(FUTURES, Date.parse('2026-12-20T18:00:00-05:00'))).toBe(true);
    expect(isInSession(FUTURES, Date.parse('2026-12-21T03:00:00-05:00'))).toBe(true);
    expect(isInSession(FUTURES, Date.parse('2026-12-21T17:30:00-05:00'))).toBe(false);
    expect(isInSession(FUTURES, Date.parse('2026-12-18T17:00:00-05:00'))).toBe(false);
  });

  it("should open Taiwan's futures twice a day, the night into Saturday", () => {
    expect(isInSession(TAIFEX, Date.parse('2026-12-24T08:45:00+08:00'))).toBe(true);
    expect(isInSession(TAIFEX, Date.parse('2026-12-24T14:00:00+08:00'))).toBe(false);
    expect(isInSession(TAIFEX, Date.parse('2026-12-24T15:00:00+08:00'))).toBe(true);
    expect(isInSession(TAIFEX, Date.parse('2026-12-26T04:59:00+08:00'))).toBe(true);
    expect(isInSession(TAIFEX, Date.parse('2026-12-28T04:59:00+08:00'))).toBe(false);
  });

  it('should leave the night to those that trade in it', () => {
    expect(isInSession(TAIFEX_DAY, Date.parse('2026-12-24T09:00:00+08:00'))).toBe(true);
    expect(isInSession(TAIFEX_DAY, Date.parse('2026-12-24T20:00:00+08:00'))).toBe(false);
  });

  it('should keep the weekend closed, except for crypto', () => {
    const saturday = Date.parse('2026-12-26T10:00:00+08:00');
    expect(isInSession(TAIWAN, saturday)).toBe(false);
    expect(isInSession(CRYPTO, saturday)).toBe(true);
  });
});

describe('isTaiwanFuturesClosed', () => {
  const at = (clock: string): number => Date.parse(`${clock}:00+08:00`);

  it('should close in the break between the day and the night session', () => {
    expect(isTaiwanFuturesClosed(TAIFEX, '2026-12-23', at('2026-12-23T13:44'))).toBe(false);
    expect(isTaiwanFuturesClosed(TAIFEX, '2026-12-23', at('2026-12-23T13:45'))).toBe(true);
    expect(isTaiwanFuturesClosed(TAIFEX, '2026-12-23', at('2026-12-23T14:59'))).toBe(true);
    expect(isTaiwanFuturesClosed(TAIFEX, '2026-12-23', at('2026-12-23T15:00'))).toBe(false);
  });

  it('should close before the open, whether or not the night is in', () => {
    const early = at('2026-12-23T08:00');
    expect(isTaiwanFuturesClosed(TAIFEX, '2026-12-22', early)).toBe(true);
    expect(isTaiwanFuturesClosed(TAIFEX, '2026-12-23', early)).toBe(true);
    expect(isTaiwanFuturesClosed(TAIFEX, '2026-12-22', at('2026-12-23T08:45'))).toBe(false);
  });

  it('should trade through the night of a Friday and close for the weekend after it', () => {
    expect(isTaiwanFuturesClosed(TAIFEX, '2026-12-18', at('2026-12-19T04:59'))).toBe(false);
    expect(isTaiwanFuturesClosed(TAIFEX, '2026-12-18', at('2026-12-19T05:00'))).toBe(true);
    expect(isTaiwanFuturesClosed(TAIFEX, '2026-12-18', at('2026-12-20T20:00'))).toBe(true);
    expect(isTaiwanFuturesClosed(TAIFEX, '2026-12-21', at('2026-12-20T20:00'))).toBe(true);
  });

  it('should close on a holiday that the night before it tells of', () => {
    expect(isTaiwanFuturesClosed(TAIFEX, '2026-12-28', at('2026-12-25T10:00'))).toBe(true);
    expect(isTaiwanFuturesClosed(TAIFEX, '2026-12-28', at('2026-12-25T20:00'))).toBe(true);
  });

  it('should close for the night where the day session counts alone', () => {
    expect(isTaiwanFuturesClosed(TAIFEX_DAY, '2026-12-23', at('2026-12-23T20:00'))).toBe(true);
    expect(isTaiwanFuturesClosed(TAIFEX, '2026-12-23', at('2026-12-23T20:00'))).toBe(false);
  });
});

describe('expectsPrices', () => {
  it('should wait for the delayed prices after the close', () => {
    const instrument = { ...TAIWAN, delayMinutes: 20 };
    expect(expectsPrices(instrument, Date.parse('2026-12-24T13:54:00+08:00'))).toBe(true);
    expect(expectsPrices(instrument, Date.parse('2026-12-24T13:55:00+08:00'))).toBe(false);
  });

  it('should not expect any before the open', () => {
    const instrument = { ...TAIWAN, delayMinutes: 20 };
    expect(expectsPrices(instrument, Date.parse('2026-12-24T08:30:00+08:00'))).toBe(false);
  });

  it('should always expect those of crypto', () => {
    expect(expectsPrices({ ...CRYPTO, delayMinutes: 0 }, 0)).toBe(true);
  });
});

describe('getMinutesPerDay', () => {
  it('should count the minutes from the open to the close', () => {
    expect(getMinutesPerDay(TAIWAN)).toBe(270);
    expect(getMinutesPerDay(NEW_YORK)).toBe(390);
    expect(getMinutesPerDay(CHICAGO)).toBe(405);
  });

  it('should count a session that runs past midnight', () => {
    expect(getMinutesPerDay(FUTURES)).toBe(23 * 60);
  });

  it('should add up two sessions', () => {
    expect(getMinutesPerDay(TAIFEX)).toBe(300 + 840);
    expect(getMinutesPerDay(TAIFEX_DAY)).toBe(300);
  });

  it('should count the whole day for crypto', () => {
    expect(getMinutesPerDay(CRYPTO)).toBe(24 * 60);
  });
});

describe('getTradingDate', () => {
  it('should read the date at the exchange', () => {
    const time = Date.parse('2026-12-24T18:00:00Z');
    expect(getTradingDate(time, { timeZone: 'Asia/Taipei' })).toBe(Date.UTC(2026, 11, 25));
    expect(getTradingDate(time, { timeZone: 'America/New_York' })).toBe(Date.UTC(2026, 11, 24));
  });

  it('should count the evening of futures to the next day', () => {
    const calendar = { timeZone: 'America/New_York', type: 'futures' };
    const close = Date.parse('2026-12-31T17:00:00-05:00');
    const open = Date.parse('2026-12-31T18:00:00-05:00');
    expect(getTradingDate(close, calendar)).toBe(Date.UTC(2026, 11, 31));
    expect(getTradingDate(open, calendar)).toBe(Date.UTC(2027, 0, 1));
  });

  it("should start a day of Taiwan's futures with the night session at 15:00", () => {
    const calendar = { timeZone: 'Asia/Taipei', type: 'futures' };
    const read = (clock: string) => getTradingDate(Date.parse(`${clock}:00+08:00`), calendar);
    expect(read('2026-12-23T08:45')).toBe(Date.UTC(2026, 11, 23));
    expect(read('2026-12-23T14:59')).toBe(Date.UTC(2026, 11, 23));
    expect(read('2026-12-23T15:00')).toBe(Date.UTC(2026, 11, 24));
    expect(read('2026-12-24T04:59')).toBe(Date.UTC(2026, 11, 24));
  });

  it("should count the whole night of a Friday in Taiwan's futures to the Monday", () => {
    const calendar = { timeZone: 'Asia/Taipei', type: 'futures' };
    const read = (clock: string) => getTradingDate(Date.parse(`${clock}:00+08:00`), calendar);
    const monday = Date.UTC(2026, 11, 21);
    expect(read('2026-12-18T14:59')).toBe(Date.UTC(2026, 11, 18));
    for (const clock of ['2026-12-18T15:00', '2026-12-18T17:59', '2026-12-18T18:00']) {
      expect(read(clock)).toBe(monday);
    }
    for (const clock of ['2026-12-19T04:59', '2026-12-20T20:00', '2026-12-21T09:00']) {
      expect(read(clock)).toBe(monday);
    }
  });

  it('should start a crypto day at midnight UTC', () => {
    const midnight = Date.UTC(2026, 11, 25);
    expect(getTradingDate(midnight - 1, { timeZone: 'UTC' })).toBe(Date.UTC(2026, 11, 24));
    expect(getTradingDate(midnight, { timeZone: 'UTC' })).toBe(midnight);
  });
});

describe('isNewestBarComplete', () => {
  const calendar = { timeZone: 'Asia/Taipei', type: 'stock' };
  const wednesday = { time: Date.UTC(2026, 11, 23) };
  const thursday = { time: Date.UTC(2026, 11, 24) };

  it('should wait for the close of the day', () => {
    const now = Date.parse('2026-12-24T11:00:00+08:00');
    const context = { calendar, now, timeframe: '1d' };
    expect(isNewestBarComplete(thursday, { ...context, isMarketClosed: false })).toBe(false);
    expect(isNewestBarComplete(thursday, { ...context, isMarketClosed: true })).toBe(true);
  });

  it('should keep the bar of the day before complete until the first late prices come', () => {
    const now = Date.parse('2026-12-24T09:05:00+08:00');
    const context = { calendar, isMarketClosed: false, now };
    const lastHalfHour = { time: Date.parse('2026-12-23T13:00:00+08:00') };
    const firstHalfHour = { time: Date.parse('2026-12-24T09:00:00+08:00') };
    expect(isNewestBarComplete(wednesday, { ...context, timeframe: '1d' })).toBe(true);
    expect(isNewestBarComplete(lastHalfHour, { ...context, timeframe: '30m' })).toBe(true);
    expect(isNewestBarComplete(firstHalfHour, { ...context, timeframe: '30m' })).toBe(false);
  });

  describe("of Taiwan's futures", () => {
    const at = (clock: string): number => Date.parse(`${clock}:00+08:00`);
    const futures = { calendar: { timeZone: 'Asia/Taipei', type: 'futures' }, timeframe: '1d' };
    const nightOnly = at('2026-12-24T05:00');
    const dayClose = at('2026-12-24T13:45');

    it('should wait for the day session however late it is, once the next night has begun', () => {
      for (const clock of ['2026-12-24T15:00', '2026-12-24T16:30', '2026-12-25T09:00']) {
        const context = { ...futures, isMarketClosed: false, now: at(clock) };
        expect(isNewestBarComplete(thursday, { ...context, quotedAt: nightOnly })).toBe(false);
        expect(isNewestBarComplete(thursday, { ...context, quotedAt: dayClose })).toBe(true);
      }
    });

    it('should wait for it over a weekend as well', () => {
      const monday = { time: Date.UTC(2026, 11, 21) };
      const context = { ...futures, isMarketClosed: false, now: at('2026-12-21T15:30') };
      const friday = at('2026-12-19T05:00');
      expect(isNewestBarComplete(monday, { ...context, quotedAt: friday })).toBe(false);
      const close = at('2026-12-21T13:45');
      expect(isNewestBarComplete(monday, { ...context, quotedAt: close })).toBe(true);
    });

    it('should not take a day for complete without a quote', () => {
      const context = { ...futures, isMarketClosed: false, now: at('2026-12-24T15:30') };
      expect(isNewestBarComplete(thursday, context)).toBe(false);
      expect(isNewestBarComplete(thursday, { ...context, quotedAt: null })).toBe(false);
    });

    it('should be complete in the break after a day session that is in', () => {
      const context = { ...futures, now: at('2026-12-24T14:00'), quotedAt: dayClose };
      expect(isNewestBarComplete(thursday, { ...context, isMarketClosed: true })).toBe(true);
    });
  });

  it('should ask for no quote of any other market', () => {
    const now = Date.parse('2026-12-24T18:30:00-05:00');
    const calendar = { timeZone: 'America/New_York', type: 'futures' };
    const context = { calendar, isMarketClosed: false, now, timeframe: '1d' };
    expect(isNewestBarComplete(thursday, context)).toBe(true);
  });

  it('should not take the close of a day for the end of a week or a month', () => {
    const context = { calendar, isMarketClosed: true };
    expect(isNewestBarComplete(thursday, { ...context, timeframe: '1w' })).toBe(false);
    expect(isNewestBarComplete(thursday, { ...context, timeframe: '1M' })).toBe(false);
  });
});
