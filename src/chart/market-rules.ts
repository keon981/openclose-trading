import type { MarketConfig, SymbolInfo } from '@tradecanvas/chart';
import { getTradingHours } from '../market/sessions.ts';
import { FUTURES_PRODUCTS, readFuturesSource } from '../market/taiwan-futures.ts';
import {
  isTaiwanEquityType,
  isTaiwanFundType,
  isTaiwanSecurityType,
  type Instrument,
} from '../market/types.ts';
import { FALL_COLOR, RISE_COLOR } from './theme.ts';

/** The price steps of the Taiwan exchanges, from each price up. Below the first it is the tick, 0.01. */
const TAIWAN_STOCK_STEPS = [
  { from: 10, step: 0.05 },
  { from: 50, step: 0.1 },
  { from: 100, step: 0.5 },
  { from: 500, step: 1 },
  { from: 1000, step: 5 },
];
const TAIWAN_FUND_STEPS = [{ from: 50, step: 0.05 }];
const TAIWAN_LIMIT_PERCENT = 10;
const TAIWAN_BOARD_LOT = 1000;
/** What a point of a US futures contract is worth: the contract units CME Group publishes. */
const US_POINT_VALUES: Record<string, number> = {
  'BTC=F': 5,
  'CL=F': 1000,
  'ES=F': 50,
  'GC=F': 100,
  'HG=F': 25_000,
  'M2K=F': 5,
  'MES=F': 5,
  'MNQ=F': 2,
  'MYM=F': 0.5,
  'NG=F': 10_000,
  'NQ=F': 20,
  'RTY=F': 50,
  'SI=F': 5000,
  'YM=F': 5,
};

const getTaiwanSteps = (type?: string): typeof TAIWAN_STOCK_STEPS =>
  isTaiwanFundType(type) ? TAIWAN_FUND_STEPS : isTaiwanEquityType(type) ? TAIWAN_STOCK_STEPS : [];

/** The least a price can move by. */
export const getPriceStep = (
  { currency, minTick = 0.01, type }: { currency?: string; minTick?: number; type?: string } = {},
  price: number,
): number => {
  const steps = currency === 'TWD' ? getTaiwanSteps(type) : [];
  return steps.findLast(({ from }) => price >= from)?.step ?? minTick;
};

const countDecimals = (tick: number): number => {
  const [, exponent = '0'] = tick.toExponential().split('e');
  const digits = tick.toExponential().split('e')[0].split('.')[1]?.length ?? 0;
  return Math.max(0, digits - Number(exponent));
};

const getTaiwanRules = (type: Instrument['type']): Partial<MarketConfig> => {
  if (!isTaiwanSecurityType(type)) {
    return {};
  }
  const priceLimits = {
    ceilingPercent: TAIWAN_LIMIT_PERCENT,
    enabled: true,
    floorPercent: TAIWAN_LIMIT_PERCENT,
  };
  return {
    ...(isTaiwanEquityType(type) || type === 'reit' ? { priceLimits } : {}),
    priceSteps: getTaiwanSteps(type),
    volumeUnit: TAIWAN_BOARD_LOT,
  };
};

/** Undefined for what is not a contract, and for one whose worth is not known here. */
const getPointValue = (instrument: Instrument): number | undefined =>
  instrument.market === 'taifex'
    ? FUTURES_PRODUCTS[readFuturesSource(instrument).product].pointValue
    : US_POINT_VALUES[instrument.id];

/**
 * The rules the chart applies to a symbol. Stocks and REITs get daily limits: another fund may
 * hold foreign shares or leverage, and then the 10% does not apply.
 */
export const getMarketConfig = (instrument: Instrument): MarketConfig => {
  const { currency, exchange, market, minTick, timeZone, type } = instrument;
  const contractMultiplier = getPointValue(instrument);
  return {
    colorScheme: {
      ceiling: RISE_COLOR,
      down: FALL_COLOR,
      floor: FALL_COLOR,
      reference: '#f0b90b',
      unchanged: '#9e9e9e',
      up: RISE_COLOR,
    },
    currency,
    exchange,
    pricePrecision: countDecimals(minTick),
    priceStep: minTick,
    timeZone,
    type: type === 'crypto' || type === 'futures' ? type : 'stock',
    ...(market === 'tw' ? getTaiwanRules(type) : {}),
    ...(contractMultiplier === undefined ? {} : { contractMultiplier }),
  };
};

export const toSymbolInfo = (instrument: Instrument): SymbolInfo => {
  const sessions = getTradingHours(instrument);
  return {
    currency: instrument.currency,
    delayMinutes: instrument.delayMinutes,
    description: instrument.name,
    exchange: instrument.exchange,
    minTick: instrument.minTick,
    pricePrecision: countDecimals(instrument.minTick),
    symbol: instrument.id,
    timeZone: instrument.timeZone,
    type: instrument.type,
    ...(sessions.length > 0 ? { sessions } : {}),
  };
};
