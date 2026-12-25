import { describe, expect, test } from 'vite-plus/test';
import {
  readFuturesPrices,
  readInstitutionPositions,
  readLargeTraders,
  readOptionPrices,
  readPutCallRatios,
} from '../../market/derivatives.ts';
import { MARKET_LISTS } from '../__mocks__/market-lists.ts';

type FuturesRows = Parameters<typeof readFuturesPrices>[0];
type PositionRows = Parameters<typeof readInstitutionPositions>[0];

const FUTURES = readFuturesPrices(MARKET_LISTS.futures as FuturesRows);

describe('readFuturesPrices', () => {
  test('keeps a day and the night before it apart', () => {
    const near = FUTURES.filter(
      ({ contract, date }) => date === '2026-12-24' && contract === '202701',
    );
    expect(near).toEqual([
      expect.objectContaining({ close: 38162, openInterest: null, session: 'night' }),
      expect.objectContaining({
        close: 38306,
        openInterest: 119912,
        session: 'day',
        settlement: 38287,
      }),
    ]);
  });

  test('leaves out spreads, weekly contracts and contracts that did not trade', () => {
    expect(FUTURES.every(({ contract }) => /^\d{6}$/.test(contract))).toBe(true);
    expect(FUTURES.every(({ close }) => close > 0)).toBe(true);
  });

  test('rounds prices that the source writes with a tail', () => {
    const [row] = MARKET_LISTS.futures as FuturesRows;
    const [price] = readFuturesPrices([{ ...row, close: 2383.6001, settlement_price: 2916.3999 }]);
    expect(price).toMatchObject({ close: 2383.6, settlement: 2916.4 });
  });

  test('reads days from before there was a night session', () => {
    expect(FUTURES.filter(({ date }) => date === '2010-01-04')).toEqual([
      expect.objectContaining({ contract: '201001', session: 'day' }),
    ]);
  });
});

describe('readInstitutionPositions', () => {
  test('reads futures by investor', () => {
    const positions = readInstitutionPositions(MARKET_LISTS.futuresPositions as PositionRows);
    expect(positions.map(({ investor, kind }) => `${investor} ${kind}`)).toEqual([
      'dealer future',
      'trust future',
      'foreign future',
    ]);
  });

  test('tells calls from puts', () => {
    const positions = readInstitutionPositions(MARKET_LISTS.optionPositions as PositionRows);
    expect(
      positions.find(({ investor, kind }) => investor === 'dealer' && kind === 'call'),
    ).toEqual(
      expect.objectContaining({ longContracts: 28138, product: 'TXO', shortContracts: 22341 }),
    );
    expect(positions.filter(({ kind }) => kind === 'put')).toHaveLength(3);
  });

  test('refuses an investor it does not know', () => {
    const [row] = MARKET_LISTS.futuresPositions as PositionRows;
    expect(() => readInstitutionPositions([{ ...row, institutional_investors: '散戶' }])).toThrow(
      '散戶',
    );
  });
});

describe('readOptionPrices', () => {
  const options = readOptionPrices(MARKET_LISTS.options, MARKET_LISTS.optionDeltas);

  test('takes the day session of the index options alone', () => {
    expect(options).toHaveLength(8);
  });

  test('joins each option with its delta and its last day', () => {
    expect(
      options.find(
        ({ contract, side, strike }) =>
          contract === '202612F4' && side === 'call' && strike === 38000,
      ),
    ).toEqual({
      ask: 445,
      bid: 439,
      close: 442,
      contract: '202612F4',
      date: '2026-12-24',
      delta: 0.635,
      expiresOn: '2026-12-28',
      openInterest: 1996,
      settlement: 442,
      side: 'call',
      strike: 38000,
      volume: 5224,
    });
  });

  test('has no price for an option that did not trade', () => {
    expect(
      options.find(({ side, strike, volume }) => side === 'call' && strike === 32400 && !volume),
    ).toMatchObject({ ask: null, bid: null, close: null });
  });

  test('has no delta without the list of them', () => {
    expect(readOptionPrices(MARKET_LISTS.options, [])[0]).toMatchObject({
      delta: null,
      expiresOn: null,
    });
  });
});

describe('readLargeTraders', () => {
  const positions = readLargeTraders(MARKET_LISTS.largeTraders);

  test('keeps index futures alone', () => {
    expect(positions.every(({ product }) => product === 'TX')).toBe(true);
    expect(positions).toHaveLength(6);
  });

  test('names the weeklies and the sum of all contracts', () => {
    expect(new Set(positions.map(({ contract }) => contract))).toEqual(
      new Set(['202701', 'all', 'week']),
    );
  });

  test('tells institutions from all traders', () => {
    const all = positions.filter(({ contract }) => contract === 'all');
    expect(all.map(({ isInstitutional, top10Long }) => [isInstitutional, top10Long])).toEqual([
      [false, 101991],
      [true, 100116],
    ]);
  });
});

describe('readPutCallRatios', () => {
  test('reads each day', () => {
    expect(readPutCallRatios(MARKET_LISTS.putCallRatios)[0]).toEqual({
      callOpenInterest: 96253,
      callVolume: 106583,
      date: '2026-12-24',
      putOpenInterest: 57700,
      putVolume: 133483,
    });
  });

  test('has none when the list is empty', () => {
    expect(readPutCallRatios([])).toEqual([]);
  });

  test('refuses a list without the columns', () => {
    expect(() => readPutCallRatios([{ Date: '20261224' }])).toThrow('CallOI');
  });
});
