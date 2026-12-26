import { describe, expect, it } from 'vite-plus/test';
import {
  getFuturesQuote,
  isBeforeOpening,
  readFuturesSource,
  TAIWAN_FUTURES,
  type ContractSession,
} from '../../market/taiwan-futures.ts';

const DAY: ContractSession = {
  close: 38306,
  date: '2026-12-24',
  high: 38471,
  low: 37777,
  open: 37935,
  session: 'day',
  settlement: 38287,
  volume: 46609,
};
const NIGHT: ContractSession = {
  close: 38162,
  date: '2026-12-24',
  high: 38203,
  low: 37272,
  open: 37450,
  session: 'night',
  settlement: null,
  volume: 36025,
};
const DAY_BEFORE = { ...DAY, date: '2026-12-23', settlement: 37364 };

describe('TAIWAN_FUTURES', () => {
  it('should list every product twice, each under a symbol of its own', () => {
    const ids = TAIWAN_FUTURES.map(({ id }) => id);
    expect(ids).toContain('TXF1!');
    expect(ids).toContain('TXFD1!');
    expect(new Set(ids).size).toBe(10);
  });

  it('should tell from a source whether the night counts', () => {
    expect(readFuturesSource({ sourceSymbol: 'MTX' })).toEqual({
      isDaySession: false,
      product: 'MTX',
    });
    expect(readFuturesSource({ sourceSymbol: 'MTX:day' })).toEqual({
      isDaySession: true,
      product: 'MTX',
    });
  });

  it('should know the product of every symbol it lists', () => {
    expect(new Set(TAIWAN_FUTURES.map((item) => readFuturesSource(item).product))).toEqual(
      new Set(['MTX', 'TE', 'TF', 'TMF', 'TX']),
    );
  });
});

describe('isBeforeOpening', () => {
  it('should last from the end of a night over the holidays after it', () => {
    expect(isBeforeOpening('2026-12-28', Date.parse('2026-12-25T10:00:00+08:00'))).toBe(true);
    expect(isBeforeOpening('2026-12-28', Date.parse('2026-12-28T08:44:59+08:00'))).toBe(true);
  });

  it('should end when the day session opens', () => {
    expect(isBeforeOpening('2026-12-28', Date.parse('2026-12-28T08:45:00+08:00'))).toBe(false);
  });

  it('should not cover the night that follows a day', () => {
    expect(isBeforeOpening('2026-12-24', Date.parse('2026-12-24T20:00:00+08:00'))).toBe(false);
  });
});

describe('getFuturesQuote', () => {
  it('should open a day with the night before it and close it with the day session', () => {
    expect(getFuturesQuote('TXF1!', [DAY, NIGHT, DAY_BEFORE], false)).toMatchObject({
      change: 942,
      high: 38471,
      isMarketClosed: false,
      last: 38306,
      low: 37272,
      open: 37450,
      prevClose: 37364,
      time: Date.parse('2026-12-24T13:45:00+08:00'),
      volume: 82634,
    });
  });

  it('should stand at the end of a night whose trading day is still to come', () => {
    const night = { ...NIGHT, close: 37988, date: '2026-12-28' };
    expect(getFuturesQuote('TXF1!', [night, DAY, NIGHT], true)).toMatchObject({
      change: -299,
      isMarketClosed: true,
      last: 37988,
      prevClose: 38287,
      time: Date.parse('2026-12-25T05:00:00+08:00'),
      volume: 36025,
    });
  });

  it('should measure the first day of a contract against its own settlement', () => {
    // Beside it on 12/16 was the contract of December, which closed at 36826.
    const first = { ...DAY, close: 38529, date: '2026-12-17', settlement: 38537 };
    const before = { ...DAY, close: 36915, date: '2026-12-16', settlement: 36914 };
    expect(getFuturesQuote('TXF1!', [first, before], false)).toMatchObject({
      change: 1615,
      prevClose: 36914,
    });
  });

  it('should leave the night out when it is not given one', () => {
    expect(getFuturesQuote('TXFD1!', [DAY, DAY_BEFORE], false)).toMatchObject({
      low: 37777,
      open: 37935,
      volume: 46609,
    });
  });

  it('should have nothing to say without a settlement price to compare with', () => {
    expect(getFuturesQuote('TXF1!', [], false)).toBeUndefined();
    expect(getFuturesQuote('TXF1!', [DAY, NIGHT], false)).toBeUndefined();
  });
});
