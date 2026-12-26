export interface TradingCosts {
  /** On every order, in percent of its value. */
  feePercent: number;
  /** Whether purchases are taxed as sales are. */
  isBuyTaxed?: boolean;
  /** On every sale besides, in percent of its value. */
  taxPercent: number;
}

interface TradedSymbol {
  currency?: string;
  type?: string;
}

const NO_COSTS: TradingCosts = { feePercent: 0, taxPercent: 0 };
/** The brokerage fee's ceiling, before any discount. */
const TAIWAN_FEE = 0.1425;
const TAIWAN_STOCK_TAX = 0.3;
const TAIWAN_FUND_TAX = 0.1;
/** The transaction tax on index futures, which both sides of a trade pay. */
const TAIWAN_FUTURES_TAX = 0.002;
/** Binance's spot fee for a regular account. */
const CRYPTO_FEE = 0.1;

/** What trading a symbol costs at the usual rates. Brokers set their own fees on futures: none here. */
export const getTradingCosts = ({ currency, type }: TradedSymbol): TradingCosts => {
  if (type === 'crypto') {
    return { feePercent: CRYPTO_FEE, taxPercent: 0 };
  }
  if (currency !== 'TWD') {
    return NO_COSTS;
  }
  switch (type) {
    case 'bond_etf':
    case 'reit':
      // The tax is suspended on the former, and the law on securitised property exempts the latter.
      return { feePercent: TAIWAN_FEE, taxPercent: 0 };
    case 'etf':
    case 'etn':
    case 'tdr':
      return { feePercent: TAIWAN_FEE, taxPercent: TAIWAN_FUND_TAX };
    case 'futures':
      return { feePercent: 0, isBuyTaxed: true, taxPercent: TAIWAN_FUTURES_TAX };
    case 'preferred':
    case 'stock':
      return { feePercent: TAIWAN_FEE, taxPercent: TAIWAN_STOCK_TAX };
    default:
      return NO_COSTS;
  }
};
