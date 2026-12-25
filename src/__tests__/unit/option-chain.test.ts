import { describe, expect, it } from 'vite-plus/test';
import {
  describeContract,
  findCrowdedStrike,
  findNearestContract,
  getImpliedPrice,
  type OptionQuote,
  type OptionStrike,
} from '../../market/option-chain.ts';

const toQuote = (settlement: number | null, openInterest = 0): OptionQuote => ({
  ask: null,
  bid: null,
  close: null,
  delta: null,
  openInterest,
  openInterestChange: null,
  settlement,
  volume: 0,
});

const STRIKES: OptionStrike[] = [
  { call: toQuote(700, 10), put: toQuote(200, 900), strike: 37500 },
  { call: toQuote(442, 1996), put: toQuote(342, 873), strike: 38000 },
  { call: toQuote(200, 1200), put: toQuote(600, 50), strike: 38500 },
];

describe('findNearestContract', () => {
  const contracts = [
    { contract: '202612F4', expiresOn: '2026-12-28' },
    { contract: '202612W5', expiresOn: '2026-12-30' },
    { contract: '202701', expiresOn: '2027-01-20' },
  ];

  it('should take the first to expire after the day', () => {
    expect(findNearestContract(contracts, '2026-12-24')?.contract).toBe('202612F4');
  });

  it('should pass over one that expired on the day itself', () => {
    expect(findNearestContract(contracts, '2026-12-28')?.contract).toBe('202612W5');
  });

  it('should take the first when none has a known last day', () => {
    const unknown = contracts.map((item) => ({ ...item, expiresOn: null }));
    expect(findNearestContract(unknown, '2026-12-24')?.contract).toBe('202612F4');
    expect(findNearestContract([], '2026-12-24')).toBeUndefined();
  });
});

describe('describeContract', () => {
  it('should set the week apart from the month', () => {
    expect(describeContract('202612W5')).toBe('2026/12 W5');
    expect(describeContract('202612F4')).toBe('2026/12 F4');
  });

  it('should leave nothing behind a month', () => {
    expect(describeContract('202701')).toBe('2027/01');
  });
});

describe('getImpliedPrice', () => {
  it('should add the difference at the strike where call and put cost the most alike', () => {
    expect(getImpliedPrice(STRIKES)).toBe(38100);
  });

  it('should pass over strikes without both prices', () => {
    const strikes = [{ ...STRIKES[1], put: null }, STRIKES[2]];
    expect(getImpliedPrice(strikes)).toBe(38100);
  });

  it('should not guess without prices', () => {
    expect(getImpliedPrice([])).toBeNull();
    expect(getImpliedPrice([{ call: toQuote(null), put: toQuote(5), strike: 1 }])).toBeNull();
  });
});

describe('findCrowdedStrike', () => {
  it('should find the most open interest on each side', () => {
    expect(findCrowdedStrike(STRIKES, 'call')).toEqual({ openInterest: 1996, strike: 38000 });
    expect(findCrowdedStrike(STRIKES, 'put')).toEqual({ openInterest: 900, strike: 37500 });
  });

  it('should take the lower strike of two alike', () => {
    const strikes = [STRIKES[1], { ...STRIKES[1], strike: 38100 }];
    expect(findCrowdedStrike(strikes, 'call')?.strike).toBe(38000);
  });

  it('should find none where nobody holds any', () => {
    expect(findCrowdedStrike([{ call: toQuote(1), put: null, strike: 1 }], 'call')).toBeNull();
    expect(findCrowdedStrike([], 'put')).toBeNull();
  });
});
