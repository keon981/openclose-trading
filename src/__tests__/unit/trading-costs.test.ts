import { describe, expect, it } from 'vite-plus/test';
import { getTradingCosts } from '../../market/trading-costs.ts';

describe('getTradingCosts', () => {
  it('should tax the sale of a Taiwan stock more than that of a fund', () => {
    expect(getTradingCosts({ currency: 'TWD', type: 'stock' })).toEqual({
      feePercent: 0.1425,
      taxPercent: 0.3,
    });
    expect(getTradingCosts({ currency: 'TWD', type: 'etf' })).toEqual({
      feePercent: 0.1425,
      taxPercent: 0.1,
    });
  });

  it.each([
    ['preferred', 0.3],
    ['etn', 0.1],
    ['tdr', 0.1],
    ['bond_etf', 0],
    ['reit', 0],
  ])('should tax the sale of a %s at %f%%', (type, taxPercent) => {
    expect(getTradingCosts({ currency: 'TWD', type })).toEqual({ feePercent: 0.1425, taxPercent });
  });

  it("should charge the futures' tax on both sides, and no broker's fee", () => {
    expect(getTradingCosts({ currency: 'TWD', type: 'futures' })).toEqual({
      feePercent: 0,
      isBuyTaxed: true,
      taxPercent: 0.002,
    });
  });

  it('should charge a fee on crypto in any currency', () => {
    expect(getTradingCosts({ currency: 'USDT', type: 'crypto' }).feePercent).toBe(0.1);
    expect(getTradingCosts({ type: 'crypto' }).feePercent).toBe(0.1);
  });

  it('should be free where nothing is charged or known', () => {
    const free = { feePercent: 0, taxPercent: 0 };
    expect(getTradingCosts({ currency: 'USD', type: 'stock' })).toEqual(free);
    expect(getTradingCosts({ currency: 'TWD', type: 'index' })).toEqual(free);
    expect(getTradingCosts({})).toEqual(free);
  });
});
