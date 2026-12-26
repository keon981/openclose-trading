import { z } from 'zod';
import { fetchAnswer, parseNumber } from './exchange-tables.ts';
import { fetchFinMind } from './finmind.ts';
import type { FuturesProduct } from './taiwan-futures.ts';

export type FuturesSession = 'day' | 'night';

/** A contract in one session. The night session counts for the trading day that follows it. */
export interface FuturesPrice {
  close: number;
  /** The month it settles in, as `202701`. */
  contract: string;
  date: string;
  high: number;
  low: number;
  open: number;
  /** Null for the night session. */
  openInterest: number | null;
  product: string;
  session: FuturesSession;
  settlement: number | null;
  volume: number;
}

export type Investor = 'dealer' | 'foreign' | 'trust';

export type PositionKind = 'call' | 'future' | 'put';

/** What one kind of institution holds at the end of a day, in contracts and thousands of dollars. */
export interface InstitutionPosition {
  date: string;
  investor: Investor;
  kind: PositionKind;
  longAmount: number;
  longContracts: number;
  product: string;
  shortAmount: number;
  shortContracts: number;
}

/** What each kind of institution is net long of a product at the end of a day, in contracts. */
export interface PositionDay {
  date: string;
  dealer: number;
  foreign: number;
  kind: PositionKind;
  trust: number;
}

/** A contract after the newest day session, and the night session that came after it. */
export interface FuturesContractDay {
  /** From the settlement price of the day before, as every change here. */
  change: number | null;
  close: number;
  contract: string;
  date: string;
  nightChange: number | null;
  nightClose: number | null;
  openInterest: number;
  openInterestChange: number | null;
  product: string;
  /** Of the day session and the night session before it. */
  volume: number;
}

export interface OptionPrice {
  ask: number | null;
  bid: number | null;
  close: number | null;
  /** A month as `202701`, or a week as `202612W5` or `202612F4`. */
  contract: string;
  date: string;
  delta: number | null;
  expiresOn: string | null;
  openInterest: number;
  settlement: number | null;
  side: 'call' | 'put';
  strike: number;
  volume: number;
}

/** What the largest five and ten traders hold of a contract, in contracts. */
export interface LargeTraderPosition {
  /** A month as `202701`, `week` for the weeklies, or `all`. */
  contract: string;
  date: string;
  /** Whether it counts institutions alone. */
  isInstitutional: boolean;
  openInterest: number;
  product: string;
  top10Long: number;
  top10Short: number;
  top5Long: number;
  top5Short: number;
}

export interface PutCallRatio {
  callOpenInterest: number;
  callVolume: number;
  date: string;
  putOpenInterest: number;
  putVolume: number;
}

/** How the futures and options market stands after its newest day. */
export interface DerivativesDay {
  contracts: FuturesContractDay[];
  /** Whether newer days are missing because the source has no requests left. */
  isLimited: boolean;
  largeTraders: LargeTraderPosition[];
  /** Every day known, oldest first. */
  ratios: PutCallRatio[];
}

const TAIFEX = 'https://openapi.taifex.com.tw/v1';
export const OPTION_PRODUCT = 'TXO';
const INVESTORS: Record<string, Investor> = { 外資: 'foreign', 投信: 'trust', 自營商: 'dealer' };
const LARGE_TRADER_PRODUCTS: Record<string, FuturesProduct> = { TE: 'TE', TF: 'TF', TX: 'TX' };
const LARGE_TRADER_CONTRACTS: Record<string, string> = { '666666': 'week', '999912': 'all' };

const futuresSchema = z.object({
  close: z.number(),
  contract_date: z.string(),
  date: z.string(),
  futures_id: z.string(),
  max: z.number(),
  min: z.number(),
  open: z.number(),
  open_interest: z.number(),
  settlement_price: z.number(),
  trading_session: z.enum(['after_market', 'position']),
  volume: z.number(),
});

const positionSchema = z.object({
  call_put: z.enum(['買權', '賣權']).optional(),
  date: z.string(),
  futures_id: z.string().optional(),
  institutional_investors: z.string(),
  long_open_interest_balance_amount: z.number(),
  long_open_interest_balance_volume: z.number(),
  option_id: z.string().optional(),
  short_open_interest_balance_amount: z.number(),
  short_open_interest_balance_volume: z.number(),
});

const optionSchema = z.object({
  BestAsk: z.string(),
  BestBid: z.string(),
  CallPut: z.enum(['買權', '賣權']),
  Close: z.string(),
  Contract: z.string(),
  'ContractMonth(Week)': z.string(),
  Date: z.string(),
  OpenInterest: z.string(),
  SettlementPrice: z.string(),
  StrikePrice: z.string(),
  TradingSession: z.string(),
  Volume: z.string(),
});

const deltaSchema = z.object({
  CallPut: z.enum(['買權', '賣權']),
  Contract: z.string(),
  'ContractMonth(Week)': z.string(),
  ContractSettlementDay: z.string(),
  Delta: z.string(),
  StrikePrice: z.string(),
});

const largeTraderSchema = z.object({
  Contract: z.string(),
  Date: z.string(),
  OIOfMarket: z.string(),
  SettlementMonth: z.string(),
  Top10Buy: z.string(),
  Top10Sell: z.string(),
  Top5Buy: z.string(),
  Top5Sell: z.string(),
  TypeOfTraders: z.string(),
});

const ratioSchema = z.object({
  CallOI: z.string(),
  CallVolume: z.string(),
  Date: z.string(),
  PutOI: z.string(),
  PutVolume: z.string(),
});

/** `2026-12-24` out of `20261224`. */
const parseDate = (text: string): string =>
  `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6)}`;

const parseCount = (text: string): number => parseNumber(text) ?? 0;

const getSide = (name: '買權' | '賣權'): 'call' | 'put' => (name === '買權' ? 'call' : 'put');

/** The source writes 2383.6 as 2383.6001. */
const roundPrice = (price: number): number => Math.round(price * 100) / 100;

/** Spreads and weekly contracts are left out, and so is a contract that did not trade. */
export const readFuturesPrices = (rows: z.output<typeof futuresSchema>[]): FuturesPrice[] =>
  rows
    .filter(({ close, contract_date: contract }) => /^\d{6}$/.test(contract) && close > 0)
    .map((row) => {
      const isNight = row.trading_session === 'after_market';
      return {
        close: roundPrice(row.close),
        contract: row.contract_date,
        date: row.date,
        high: roundPrice(row.max),
        low: roundPrice(row.min),
        open: roundPrice(row.open),
        openInterest: isNight ? null : row.open_interest,
        product: row.futures_id,
        session: isNight ? 'night' : 'day',
        settlement: roundPrice(row.settlement_price) || null,
        volume: row.volume,
      };
    });

export const readInstitutionPositions = (
  rows: z.output<typeof positionSchema>[],
): InstitutionPosition[] =>
  rows.map((row) => {
    const investor = INVESTORS[row.institutional_investors] as Investor | undefined;
    const product = row.futures_id ?? row.option_id;
    if (!investor || !product) {
      throw new Error(`Unknown positions of ${row.institutional_investors}`);
    }
    return {
      date: row.date,
      investor,
      kind: row.call_put ? getSide(row.call_put) : 'future',
      longAmount: row.long_open_interest_balance_amount,
      longContracts: row.long_open_interest_balance_volume,
      product,
      shortAmount: row.short_open_interest_balance_amount,
      shortContracts: row.short_open_interest_balance_volume,
    };
  });

/** The index options at the end of the day session, each with its delta. */
export const readOptionPrices = (prices: unknown, deltas: unknown): OptionPrice[] => {
  const deltaByKey = new Map(
    z
      .array(deltaSchema)
      .parse(deltas)
      .filter(({ Contract }) => Contract === OPTION_PRODUCT)
      .map((row) => [
        `${row['ContractMonth(Week)']}|${Number(row.StrikePrice)}|${row.CallPut}`,
        { delta: parseNumber(row.Delta), expiresOn: parseDate(row.ContractSettlementDay) },
      ]),
  );
  return z
    .array(optionSchema)
    .parse(prices)
    .filter(
      ({ Contract, TradingSession }) => Contract === OPTION_PRODUCT && TradingSession === '一般',
    )
    .map((row) => {
      const contract = row['ContractMonth(Week)'];
      const strike = Number(row.StrikePrice);
      const known = deltaByKey.get(`${contract}|${strike}|${row.CallPut}`);
      return {
        ask: parseNumber(row.BestAsk),
        bid: parseNumber(row.BestBid),
        close: parseNumber(row.Close),
        contract,
        date: parseDate(row.Date),
        delta: known?.delta ?? null,
        expiresOn: known?.expiresOn ?? null,
        openInterest: parseCount(row.OpenInterest),
        settlement: parseNumber(row.SettlementPrice),
        side: getSide(row.CallPut),
        strike,
        volume: parseCount(row.Volume),
      };
    });
};

export const readLargeTraders = (answer: unknown): LargeTraderPosition[] =>
  z
    .array(largeTraderSchema)
    .parse(answer)
    .filter(({ Contract }) => Contract in LARGE_TRADER_PRODUCTS)
    .map((row) => ({
      contract: LARGE_TRADER_CONTRACTS[row.SettlementMonth] ?? row.SettlementMonth,
      date: parseDate(row.Date),
      isInstitutional: row.TypeOfTraders === '1',
      openInterest: parseCount(row.OIOfMarket),
      product: LARGE_TRADER_PRODUCTS[row.Contract],
      top10Long: parseCount(row.Top10Buy),
      top10Short: parseCount(row.Top10Sell),
      top5Long: parseCount(row.Top5Buy),
      top5Short: parseCount(row.Top5Sell),
    }));

export const readPutCallRatios = (answer: unknown): PutCallRatio[] =>
  z
    .array(ratioSchema)
    .parse(answer)
    .map((row) => ({
      callOpenInterest: parseCount(row.CallOI),
      callVolume: parseCount(row.CallVolume),
      date: parseDate(row.Date),
      putOpenInterest: parseCount(row.PutOI),
      putVolume: parseCount(row.PutVolume),
    }));

export const fetchFuturesPrices = async (
  product: FuturesProduct,
  from: string,
  to: string,
): Promise<FuturesPrice[]> =>
  readFuturesPrices(
    await fetchFinMind({
      dataId: product,
      dataset: 'TaiwanFuturesDaily',
      from,
      row: futuresSchema,
      to,
    }),
  );

export const fetchInstitutionPositions = async (
  product: string,
  from: string,
  to: string,
): Promise<InstitutionPosition[]> =>
  readInstitutionPositions(
    await fetchFinMind({
      dataId: product,
      dataset:
        product === OPTION_PRODUCT
          ? 'TaiwanOptionInstitutionalInvestors'
          : 'TaiwanFuturesInstitutionalInvestors',
      from,
      row: positionSchema,
      to,
    }),
  );

/** The newest trading day's index options. */
export const fetchOptionPrices = async (): Promise<OptionPrice[]> => {
  const [prices, deltas] = await Promise.all([
    fetchAnswer(`${TAIFEX}/DailyMarketReportOpt`),
    fetchAnswer(`${TAIFEX}/DailyOptionsDelta`),
  ]);
  return readOptionPrices(prices, deltas);
};

export const fetchLargeTraders = async (): Promise<LargeTraderPosition[]> =>
  readLargeTraders(await fetchAnswer(`${TAIFEX}/OpenInterestOfLargeTradersFutures`));

/** The last month of them, day by day. */
export const fetchPutCallRatios = async (): Promise<PutCallRatio[]> =>
  readPutCallRatios(await fetchAnswer(`${TAIFEX}/PutCallRatio`));
