import type {
  IndicatorConfig,
  IndicatorDescriptor,
  IndicatorPlugin,
  IndicatorValue,
} from '@tradecanvas/chart';
import { fetch } from 'void/client';
import type { ChipDay } from '../market/chips.ts';
import { unwrap } from '../rpc/envelope.ts';
import { DailyIndicator, type DaysSource } from './daily-indicator.ts';
import { FALL_COLOR, RISE_COLOR } from './theme.ts';

const CHIPS = { id: 'chips', label: '籌碼' };

export const fetchChipDays = async (symbol: string, signal?: AbortSignal): Promise<ChipDay[]> =>
  unwrap(await fetch('/api/list-chip-days', { query: { symbol }, signal }));

/** Of the Taiwan stock on the chart. */
abstract class ChipIndicator extends DailyIndicator<ChipDay> {
  protected override fetchDays(symbol: string): Promise<ChipDay[]> {
    return fetchChipDays(symbol);
  }

  protected override findSource({ symbol }: IndicatorConfig): DaysSource {
    const hasChips =
      symbol?.currency === 'TWD' && (symbol.type === 'stock' || symbol.type === 'etf');
    return hasChips ? { key: symbol.symbol } : { note: '只有台股的個股與 ETF 有籌碼資料' };
  }
}

const sumOf = (values: (number | null)[]): number | undefined => {
  const known = values.filter((value) => value !== null);
  return known.length > 0 ? known.reduce((sum, value) => sum + value, 0) : undefined;
};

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
    { params: { investor } }: IndicatorConfig,
  ): IndicatorValue | null {
    const net = sumOf(
      days.flatMap(({ dealer, foreign, trust }) => {
        switch (investor) {
          case '外資':
            return [foreign];
          case '投信':
            return [trust];
          case '自營商':
            return [dealer];
          default:
            return [foreign, trust, dealer];
        }
      }),
    );
    return net === undefined ? null : { net };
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
