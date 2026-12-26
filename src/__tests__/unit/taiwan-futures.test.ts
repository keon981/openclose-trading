import { describe, expect, it } from 'vite-plus/test';
import {
  adjustFuturesRollover,
  FUTURES_PRODUCTS,
  getFuturesMargin,
  getFuturesQuote,
  isBeforeOpening,
  isTaiwanFutures,
  readFuturesSource,
  TAIWAN_FUTURES,
  type ContractEnd,
  type ContractSession,
  type NearestSession,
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

describe('getFuturesMargin', () => {
  it('should be the same for a product with and without its night', () => {
    expect(getFuturesMargin('TXF1!')).toEqual({ initial: 701_000, maintenance: 538_000 });
    expect(getFuturesMargin('TXFD1!')).toEqual(getFuturesMargin('TXF1!'));
    expect(getFuturesMargin('TMF1!')).toEqual({ initial: 35_050, maintenance: 26_900 });
    expect(getFuturesMargin('2330')).toBeUndefined();
  });

  it('should ask less to keep a contract than to open one', () => {
    for (const { initialMargin, maintenanceMargin } of Object.values(FUTURES_PRODUCTS)) {
      expect(maintenanceMargin).toBeLessThan(initialMargin);
    }
  });
});

describe('isTaiwanFutures', () => {
  it('should know the futures of Taiwan from the rest', () => {
    expect(['TXF1!', 'TXFD1!', '2330', 'ES=F'].map(isTaiwanFutures)).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });
});

describe('adjustFuturesRollover', () => {
  const toSession = (date: string, contract: string, price: number): NearestSession => ({
    close: price,
    contract,
    date,
    high: price + 5,
    low: price - 5,
    open: price - 1,
    volume: 100,
  });
  const toEnd = (
    date: string,
    contract: string,
    close: number,
    settlement: number | null = null,
  ): ContractEnd => ({ close, contract, date, settlement });
  const getCloses = (sessions: NearestSession[]): number[] => sessions.map(({ close }) => close);

  const SESSIONS = [
    toSession('2026-10-21', '202610', 100),
    toSession('2026-10-22', '202611', 112),
    toSession('2026-11-18', '202611', 120),
    // The night of a day comes before it, and is of the new contract already.
    toSession('2026-11-19', '202612', 118),
    toSession('2026-11-19', '202612', 119),
  ];
  const ENDS = [
    toEnd('2026-10-21', '202610', 100),
    toEnd('2026-10-21', '202611', 110),
    toEnd('2026-11-18', '202611', 120),
    toEnd('2026-11-18', '202612', 117),
  ];

  it('should keep the newest contract, and add up the gaps from there on back', () => {
    const adjusted = adjustFuturesRollover(SESSIONS, ENDS);
    expect(getCloses(adjusted)).toEqual([107, 109, 117, 118, 119]);
    expect(adjusted[0]).toEqual({
      ...SESSIONS[0],
      close: 107,
      high: 112,
      low: 102,
      open: 106,
    });
    expect(adjusted.slice(3)).toEqual(SESSIONS.slice(3));
  });

  it('should make up no gap where the new contract has no price on the day before', () => {
    const ends = ENDS.filter(({ contract, date }) => date !== '2026-11-18' || contract < '202612');
    expect(getCloses(adjustFuturesRollover(SESSIONS, ends))).toEqual([110, 112, 120, 118, 119]);
  });

  it('should compare settlement prices only when both contracts have one', () => {
    const pair = SESSIONS.slice(2, 4);
    const read = (last: number | null): number =>
      adjustFuturesRollover(pair, [
        toEnd('2026-11-18', '202611', 120, last),
        toEnd('2026-11-18', '202612', 117, 119),
      ])[0].close;
    // An expired contract has none: less its close, that of the other would make a gap of -1.
    expect(read(null)).toBe(117);
    expect(read(121)).toBe(118);
  });

  it('should leave no trace of adding fractions', () => {
    const sessions = [toSession('2026-11-18', '202611', 0.1), SESSIONS[3]];
    const ends = [toEnd('2026-11-18', '202611', 0.1), toEnd('2026-11-18', '202612', 0.3)];
    expect(adjustFuturesRollover(sessions, ends)[0].close).toBe(0.3);
  });

  it('should have nothing to do without a change of contract', () => {
    expect(adjustFuturesRollover([], [])).toEqual([]);
    expect(adjustFuturesRollover(SESSIONS.slice(1, 3), ENDS)).toEqual(SESSIONS.slice(1, 3));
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
