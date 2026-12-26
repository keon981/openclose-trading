import type { RevenueMonth, StatementItem, StatementKind } from './taiwan-financials.ts';

export interface RevenueFigures extends RevenueMonth {
  /** The year so far, in dollars; null when a month of it is missing. */
  cumulative: number | null;
  /** All three in percent. */
  cumulativeGrowth: number | null;
  monthGrowth: number | null;
  yearGrowth: number | null;
}

/** The order a statement is read in. The source does not keep to it, except for the balance. */
const READING_ORDER: Record<StatementKind, string[]> = {
  balance: [],
  'cash-flow': [
    'NetIncomeBeforeTax',
    'Depreciation',
    'AmortizationExpense',
    'InterestExpense',
    'InterestIncome',
    'TotalIncomeLossItems',
    'ReceivableIncrease',
    'InventoryIncrease',
    'AccountsPayable',
    'CashReceivedThroughOperations',
    'PayTheInterest',
    'CashFlowsFromOperatingActivities',
    'PropertyAndPlantAndEquipment',
    'OtherInvestingActivities',
    'CashProvidedByInvestingActivities',
    'ProceedsFromLongTermDebt',
    'RepaymentOfLongTermDebt',
    'RedemptionOfBonds',
    'RentalPrincipalRepayments',
    'CashFlowsProvidedFromFinancingActivities',
    'EffectOfExchangeRateChangesOnCashAndCashEquivalents',
    'CashBalancesIncrease',
    'CashBalancesBeginningOfPeriod',
    'CashBalancesEndOfPeriod',
  ],
  income: [
    'NetInterestIncome',
    'NetNonInterestIncome',
    'Revenue',
    'CostOfGoodsSold',
    'GrossProfit',
    'BadDebts',
    'OperatingExpenses',
    'OTHNOE',
    'OperatingIncome',
    'TotalNonoperatingIncomeAndExpense',
    'PreTaxIncome',
    'TAX',
    'IncomeFromContinuingOperations',
    'IncomeAfterTaxes',
    'IncomeAfterTax',
    'EquityAttributableToOwnersOfParent',
    'NoncontrollingInterests',
    'EPS',
  ],
};

/** By the size of what was before, so that a rise from a negative figure still reads as a rise. */
const getGrowth = (now: number | null, before: number | null | undefined): number | null =>
  now !== null && before ? ((now - before) / Math.abs(before)) * 100 : null;

const getMonthBefore = (month: string, count: number): string => {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number - 1 - count)).toISOString().slice(0, 7);
};

/** Each month beside the one before and the one a year before. */
export const compareRevenues = (months: RevenueMonth[]): RevenueFigures[] => {
  const revenues = new Map(months.map(({ month, revenue }) => [month, revenue]));
  const sumYear = (month: string): number | null => {
    let sum = 0;
    for (let count = Number(month.slice(5)) - 1; count >= 0; count -= 1) {
      const revenue = revenues.get(getMonthBefore(month, count));
      if (revenue === undefined) {
        return null;
      }
      sum += revenue;
    }
    return sum;
  };
  return months.map(({ month, revenue }) => {
    const yearBefore = getMonthBefore(month, 12);
    const cumulative = sumYear(month);
    return {
      cumulative,
      cumulativeGrowth: getGrowth(cumulative, sumYear(yearBefore)),
      month,
      monthGrowth: getGrowth(revenue, revenues.get(getMonthBefore(month, 1))),
      revenue,
      yearGrowth: getGrowth(revenue, revenues.get(yearBefore)),
    };
  });
};

/** Whether a line is in dollars a share, and not an amount of the whole company. */
export const isPerShare = ({ id, name }: Pick<StatementItem, 'id' | 'name'>): boolean =>
  id === 'EPS' || name.includes('每股');

/** The name of a line, with its unit when that is not the statement's. Some come with it already. */
export const nameItem = (item: Pick<StatementItem, 'id' | 'name'>): string =>
  isPerShare(item) && !item.name.endsWith('（元）') ? `${item.name}（元）` : item.name;

/** The newest quarters of a statement, newest first, and the lines that say something in them. */
export const arrangeStatement = (
  items: StatementItem[],
  { count, kind }: { count: number; kind: StatementKind },
): { items: StatementItem[]; quarters: string[] } => {
  const quarters = [...new Set(items.flatMap(({ values }) => Object.keys(values)))]
    .toSorted()
    .slice(-count)
    .toReversed();
  const order = READING_ORDER[kind];
  const getPlace = ({ id }: StatementItem): number =>
    order.includes(id) ? order.indexOf(id) : order.length;
  return {
    items: items
      .filter(({ values }) => quarters.some((quarter) => values[quarter]))
      .toSorted((a, b) => getPlace(a) - getPlace(b)),
    quarters,
  };
};
