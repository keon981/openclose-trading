import { describe, expect, it } from 'vite-plus/test';
import {
  getFuturesQuote,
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

describe('getFuturesQuote', () => {
  it('should open a day with the night before it and close it with the day session', () => {
    expect(getFuturesQuote('TXF1!', [DAY, NIGHT, DAY_BEFORE])).toMatchObject({
      change: 942,
      high: 38471,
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
    expect(getFuturesQuote('TXF1!', [night, DAY, NIGHT])).toMatchObject({
      change: -299,
      last: 37988,
      prevClose: 38287,
      time: Date.parse('2026-12-25T05:00:00+08:00'),
      volume: 36025,
    });
  });

  it('should leave the night out when it is not given one', () => {
    expect(getFuturesQuote('TXFD1!', [DAY, DAY_BEFORE])).toMatchObject({
      low: 37777,
      open: 37935,
      volume: 46609,
    });
  });

  it('should have nothing to say without a settlement price to compare with', () => {
    expect(getFuturesQuote('TXF1!', [])).toBeUndefined();
    expect(getFuturesQuote('TXF1!', [DAY, NIGHT])).toBeUndefined();
  });
});
