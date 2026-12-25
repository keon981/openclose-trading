import {
  IndicatorBase,
  IndicatorValueMap,
  type DataSeries,
  type IndicatorConfig,
  type IndicatorDescriptor,
  type IndicatorOutput,
  type IndicatorPlugin,
  type IndicatorPluginHost,
  type IndicatorTableDrawing,
  type IndicatorValue,
} from '@tradecanvas/chart';
import { fetch } from 'void/client';
import { groupChipDays, type ChipDay } from '../market/chips.ts';
import { getTradingDate } from '../market/sessions.ts';
import { unwrap } from '../rpc/envelope.ts';
import { FALL_COLOR, RISE_COLOR } from './theme.ts';

interface LoadedDays {
  days: ChipDay[];
  loadedAt: number;
}

const CHIPS = { id: 'chips', label: '籌碼' };
/** The day's reports come out one after another through the evening. */
const STALE_AFTER = 10 * 60_000;

export const fetchChipDays = async (symbol: string, signal?: AbortSignal): Promise<ChipDay[]> =>
  unwrap(await fetch('/api/list-chip-days', { query: { symbol }, signal }));

const writeNote = (text: string): IndicatorTableDrawing => ({
  cells: [{ column: 0, row: 0, text }],
  columns: 1,
  kind: 'table',
  position: 'middle-center',
  rows: 1,
});

/** An indicator of what is only known day by day, for the Taiwan stock on the chart. */
abstract class ChipIndicator extends IndicatorBase {
  private readonly hosts = new Set<IndicatorPluginHost>();
  private readonly loaded = new Map<string, LoadedDays>();
  private readonly loading = new Map<string, Set<IndicatorConfig>>();

  connect(host: IndicatorPluginHost): () => void {
    this.hosts.add(host);
    return () => this.hosts.delete(host);
  }

  override calculate(bars: DataSeries, config: IndicatorConfig): IndicatorOutput {
    const values = new IndicatorValueMap();
    const empty = { series: bars.map(() => null), values };
    const { currency, symbol, type } = config.symbol ?? { symbol: '' };
    if (!symbol) {
      return { ...empty, pending: true };
    }
    if (currency !== 'TWD' || (type !== 'stock' && type !== 'etf')) {
      return { ...empty, drawings: [writeNote('只有台股的個股與 ETF 有籌碼資料')] };
    }
    const days = this.readDays(symbol, config);
    if (!days) {
      return { ...empty, pending: true };
    }
    if (days.length === 0) {
      return { ...empty, drawings: [writeNote('還沒有這檔的籌碼資料')] };
    }

    const isIntraday = /[mh]$/.test(config.interval ?? '');
    const calendar = { timeZone: config.exchangeTimeZone ?? 'Asia/Taipei', type };
    const groups = groupChipDays(days, config.interval);
    const series = bars.map(({ time }) => {
      const group = groups.get(isIntraday ? getTradingDate(time, calendar) : time);
      const point = group ? this.readPoint(group, config) : null;
      if (point) {
        values.set(time, point);
      }
      return point;
    });
    return { series, values };
  }

  /** What a bar shows of the days it covers, which come in order and are at least one. */
  protected abstract readPoint(days: ChipDay[], config: IndicatorConfig): IndicatorValue | null;

  private readDays(symbol: string, config: IndicatorConfig): ChipDay[] | undefined {
    const known = this.loaded.get(symbol);
    if (known && Date.now() - known.loadedAt < STALE_AFTER) {
      return known.days;
    }
    const waiting = this.loading.get(symbol);
    if (waiting) {
      waiting.add(config);
    } else {
      this.loading.set(symbol, new Set([config]));
      void this.loadDays(symbol);
    }
    return known?.days;
  }

  private async loadDays(symbol: string): Promise<void> {
    let days = this.loaded.get(symbol)?.days ?? [];
    try {
      days = await fetchChipDays(symbol);
    } catch (error) {
      console.error(`Chips of ${symbol} failed:`, error);
    }
    this.loaded.set(symbol, { days, loadedAt: Date.now() });
    const waiting = this.loading.get(symbol) ?? [];
    this.loading.delete(symbol);
    for (const config of waiting) {
      for (const host of this.hosts) {
        host.recompute(config);
      }
    }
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
