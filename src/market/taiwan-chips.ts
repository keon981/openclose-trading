import { z } from 'zod';
import type { ChipDay } from './chips.ts';
import { fetchFinMind } from './finmind.ts';

const FLOW_ROW = z.object({
  buy: z.number(),
  date: z.string(),
  name: z.string(),
  sell: z.number(),
});

const MARGIN_ROW = z.object({
  MarginPurchaseTodayBalance: z.number(),
  ShortSaleTodayBalance: z.number(),
  date: z.string(),
});

export interface ChipReports {
  flows: z.output<typeof FLOW_ROW>[];
  margins: z.output<typeof MARGIN_ROW>[];
}

interface ChipCalendar {
  /** The first day the trades of the institutions are known of, when that is an earlier one. */
  flowsSince?: string;
  /** The days the stock traded. */
  tradingDates: string[];
}

const LOT = 1000;

/** The dealers were one until 2014-12, and have been told apart by what they trade for since. */
const INVESTORS: Record<string, 'dealer' | 'foreign' | 'trust'> = {
  Dealer: 'dealer',
  Dealer_Hedging: 'dealer',
  Dealer_self: 'dealer',
  Foreign_Investor: 'foreign',
  Investment_Trust: 'trust',
};

/**
 * One day after another, oldest first. The reports leave a stock out on a day the institutions did
 * not trade it, which is a day of zeros.
 */
export const readChipDays = (
  { flows, margins }: ChipReports,
  { flowsSince, tradingDates }: ChipCalendar,
): ChipDay[] => {
  const nets = new Map<string, Record<'dealer' | 'foreign' | 'trust', number>>();
  for (const { buy, date, name, sell } of flows) {
    const net = nets.get(date) ?? { dealer: 0, foreign: 0, trust: 0 };
    nets.set(date, net);
    if (name in INVESTORS) {
      net[INVESTORS[name]] += buy - sell;
    }
  }
  const balances = new Map(margins.map((row) => [row.date, row]));
  const reported = [...nets.keys(), ...balances.keys()].toSorted();
  const [first] = reported;
  const last = reported.at(-1);
  if (last === undefined) {
    return [];
  }

  const since = flowsSince ?? [...nets.keys()].toSorted().at(0);
  const between = tradingDates.filter((date) => date >= first && date <= last);
  return [...new Set([...reported, ...between])].toSorted().map((date) => {
    const net = nets.get(date) ?? { dealer: 0, foreign: 0, trust: 0 };
    const isKnown = since !== undefined && date >= since;
    const balance = balances.get(date);
    return {
      date,
      dealer: isKnown ? net.dealer / LOT : null,
      foreign: isKnown ? net.foreign / LOT : null,
      margin: balance?.MarginPurchaseTodayBalance ?? null,
      short: balance?.ShortSaleTodayBalance ?? null,
      trust: isKnown ? net.trust / LOT : null,
    };
  });
};

/** What the institutions and the margin traders did with a Taiwan stock, from a date on. */
export const fetchChipReports = async (code: string, from: string): Promise<ChipReports> => {
  const [flows, margins] = await Promise.all([
    fetchFinMind({
      dataId: code,
      dataset: 'TaiwanStockInstitutionalInvestorsBuySell',
      from,
      row: FLOW_ROW,
    }),
    fetchFinMind({
      dataId: code,
      dataset: 'TaiwanStockMarginPurchaseShortSale',
      from,
      row: MARGIN_ROW,
    }),
  ]);
  return { flows, margins };
};
