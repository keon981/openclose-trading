import type {
  IndicatorConfig,
  IndicatorDescriptor,
  IndicatorPlugin,
  IndicatorValue,
} from '@tradecanvas/chart';
import { fetch } from 'void/client';
import { findInvestor, getNet, hasFlows, type ChipDay } from '../market/chips.ts';
import { isTaiwanSecurityType } from '../market/types.ts';
import { unwrap } from '../rpc/envelope.ts';
import type { ReportAnswer } from '../rpc/report.ts';
import { DailyIndicator, type DaysSource } from './daily-indicator.ts';
import { DayLoader } from './day-loader.ts';
import { FALL_COLOR, RISE_COLOR } from './theme.ts';

const CHIPS = { id: 'chips', label: '籌碼' };

export const fetchChipDays = async (
  symbol: string,
  signal?: AbortSignal,
): Promise<ReportAnswer<ChipDay>> =>
  unwrap(await fetch('/api/list-chip-days', { query: { symbol }, signal }));

/** For everything on the charts that is made of chips. */
export const chipLoader = new DayLoader(async (symbol) => (await fetchChipDays(symbol)).rows);

/** Gets the chips of a stock again from their source, on the charts as well. */
export const refetchChips = async (symbol: string): Promise<void> => {
  unwrap(await fetch('/api/refetch-chips', { body: { symbol }, method: 'POST' }));
  chipLoader.reload(symbol);
};

export const findChipSource = ({ symbol }: IndicatorConfig): DaysSource => {
  const hasChips = symbol?.currency === 'TWD' && isTaiwanSecurityType(symbol.type);
  return hasChips ? { key: symbol.symbol } : { note: '只有台股的個股與 ETF 有籌碼資料' };
};

/** Of the Taiwan stock on the chart. */
abstract class ChipIndicator extends DailyIndicator<ChipDay> {
  protected override readonly loader = chipLoader;

  protected override findSource(config: IndicatorConfig): DaysSource {
    return findChipSource(config);
  }
}

class InstitutionFlowIndicator extends ChipIndicator {
  override descriptor: IndicatorDescriptor = {
    category: CHIPS,
    defaultConfig: { investor: '三大法人' },
    defaultStyle: { colors: [RISE_COLOR, FALL_COLOR] },
    id: 'institution-flow',
    inputs: { investor: { label: '對象', options: ['三大法人', '外資', '投信', '自營商'] } },
    name: '法人買賣超（張）',
    placement: 'panel',
    plots: [
      { color: 0, downColor: 1, key: 'net', kind: 'histogram', title: '買賣超', tone: 'sign' },
    ],
    readsInterval: true,
    readsSymbol: true,
    scale: { zero: true },
    shortName: '法人買賣超',
  };

  protected override describe({ params }: IndicatorConfig): string {
    return String(params.investor);
  }

  protected override readPoint(
    days: ChipDay[],
    { params }: IndicatorConfig,
  ): IndicatorValue | null {
    const investor = findInvestor(params.investor);
    const known = days.filter(hasFlows);
    return known.length > 0
      ? { net: Math.round(known.reduce((sum, day) => sum + getNet(day, investor), 0)) }
      : null;
  }
}

class MarginBalanceIndicator extends ChipIndicator {
  override descriptor: IndicatorDescriptor = {
    category: CHIPS,
    defaultConfig: { item: '融資餘額' },
    id: 'margin-balance',
    inputs: { item: { label: '項目', options: ['融資餘額', '融券餘額', '券資比（%）'] } },
    name: '融資融券（張）',
    placement: 'panel',
    plots: [{ color: 0, key: 'balance', title: '餘額' }],
    readsInterval: true,
    readsSymbol: true,
    shortName: '融資融券',
  };

  protected override describe({ params }: IndicatorConfig): string {
    return String(params.item);
  }

  protected override readPoint(
    days: ChipDay[],
    { params: { item } }: IndicatorConfig,
  ): IndicatorValue | null {
    const last = days.findLast(({ margin }) => margin !== null);
    if (!last || last.margin === null || last.short === null) {
      return null;
    }
    switch (item) {
      case '融券餘額':
        return { balance: last.short };
      case '券資比（%）':
        return last.margin > 0 ? { balance: (last.short / last.margin) * 100 } : null;
      default:
        return { balance: last.margin };
    }
  }
}

export const createChipIndicators = (): IndicatorPlugin[] => [
  new InstitutionFlowIndicator(),
  new MarginBalanceIndicator(),
];
