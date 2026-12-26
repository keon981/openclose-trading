import type { IndicatorConfig, IndicatorDescriptor, IndicatorValue } from '@tradecanvas/chart';
import { fetch } from 'void/client';
import type { PositionDay, PositionKind } from '../market/derivatives.ts';
import {
  FUTURES_PRODUCT_CODES,
  FUTURES_PRODUCTS,
  type FuturesProduct,
} from '../market/taiwan-futures.ts';
import { unwrap } from '../rpc/envelope.ts';
import type { ReportAnswer } from '../rpc/report.ts';
import { DailyIndicator, type DaysSource } from './daily-indicator.ts';
import { DayLoader } from './day-loader.ts';
import { FALL_COLOR, RISE_COLOR } from './theme.ts';

interface Holding {
  kind: PositionKind;
  name: string;
  product: PositionProduct;
}

type PositionProduct = FuturesProduct | typeof INDEX_OPTION;

export const INDEX_OPTION = 'TXO';

/** What the positions can be of. */
const HOLDINGS: Holding[] = [
  ...FUTURES_PRODUCT_CODES.map((product) => ({
    kind: 'future' as const,
    name: FUTURES_PRODUCTS[product].name,
    product,
  })),
  { kind: 'call', name: '台指買權', product: INDEX_OPTION },
  { kind: 'put', name: '台指賣權', product: INDEX_OPTION },
];

const findHolding = ({ params: { product } }: IndicatorConfig): Holding =>
  HOLDINGS.find(({ name }) => name === product) ?? HOLDINGS[0];

export const fetchPositionDays = async (
  product: PositionProduct,
  signal?: AbortSignal,
): Promise<ReportAnswer<PositionDay>> =>
  unwrap(await fetch('/api/list-position-days', { query: { product }, signal }));

/** How many contracts the institutions are net long, under any chart. */
class PositionIndicator extends DailyIndicator<PositionDay> {
  override descriptor: IndicatorDescriptor = {
    category: { id: 'derivatives', label: '期權' },
    defaultConfig: { investor: '外資', product: HOLDINGS[0].name },
    defaultStyle: { colors: [RISE_COLOR, FALL_COLOR] },
    id: 'institution-positions',
    inputs: {
      investor: { label: '對象', options: ['外資', '投信', '自營商', '三大法人'] },
      product: { label: '商品', options: HOLDINGS.map(({ name }) => name) },
    },
    name: '法人期權淨未平倉（口）',
    placement: 'panel',
    plots: [
      { color: 0, downColor: 1, key: 'net', kind: 'histogram', title: '淨未平倉', tone: 'sign' },
    ],
    readsInterval: true,
    readsSymbol: true,
    scale: { zero: true },
    shortName: '法人淨未平倉',
  };

  protected override readonly loader = new DayLoader(
    // Its keys are the products `findSource` gave.
    async (product) => (await fetchPositionDays(product as PositionProduct)).rows,
  );

  protected override describe({ params }: IndicatorConfig): string {
    return `${params.investor} ${params.product}`;
  }

  protected override findSource(config: IndicatorConfig): DaysSource {
    return { key: findHolding(config).product };
  }

  protected override readPoint(
    days: PositionDay[],
    config: IndicatorConfig,
  ): IndicatorValue | null {
    const { kind } = findHolding(config);
    const last = days.findLast((day) => day.kind === kind);
    if (!last) {
      return null;
    }
    switch (config.params.investor) {
      case '投信':
        return { net: last.trust };
      case '自營商':
        return { net: last.dealer };
      case '三大法人':
        return { net: last.dealer + last.foreign + last.trust };
      default:
        return { net: last.foreign };
    }
  }
}

export const createPositionIndicator = (): PositionIndicator => new PositionIndicator();
