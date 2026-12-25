import {
  IndicatorBase,
  IndicatorValueMap,
  type DataSeries,
  type DefinedIndicatorInput,
  type IndicatorConfig,
  type IndicatorDescriptor,
  type IndicatorDrawing,
  type IndicatorOutput,
  type IndicatorPlugin,
  type IndicatorRenderContext,
  type IndicatorValue,
  type InputsOf,
  type ResolvedIndicatorStyle,
  type ViewportState,
} from '@tradecanvas/chart';
import {
  runBacktest,
  type AccountRules,
  type Backtest,
  type Decision,
  type Position,
  type Strategy,
} from '../market/backtest.ts';
import { getTradingCosts } from '../market/trading-costs.ts';
import type { BacktestStore } from './backtest-store.ts';
import { getPriceStep } from './market-rules.ts';
import { drawOrderMarks, type OrderMark } from './order-marks.ts';

type Column = (number | undefined)[];
type Inputs = Record<string, DefinedIndicatorInput>;

/** What a strategy makes of the bars. */
export interface StrategyPlan {
  decide: Strategy;
  /** What it draws besides its lines and its orders. */
  draw?: (backtest: Backtest) => IndicatorDrawing[];
  /** What its plots are drawn from, bar by bar. */
  lines?: Record<string, Column>;
  /** What to know about the results. */
  note?: string;
  /** What its plots are coloured and broken by. Kept apart: an alert is offered on every line. */
  looks?: Record<string, Column>;
  palette?: string[];
}

export interface StrategyDefinition<Own extends Inputs = Inputs> extends Pick<
  IndicatorDescriptor,
  'defaultStyle' | 'fills' | 'id' | 'name' | 'plots' | 'shortName'
> {
  /** The script's own signs for its entries, by what the orders are called. */
  bubbles?: Record<string, OrderMark['bubble']>;
  /** For one that loads something of its own: the chart is what calculates it again. */
  connect?: IndicatorPlugin['connect'];
  inputs: Own;
  /** Null until what it needs is in. */
  plan(bars: DataSeries, inputs: InputsOf<Own>, config: IndicatorConfig): StrategyPlan | null;
}

const STRATEGIES = { id: 'strategies', label: '策略' };
const DAY = 24 * 60 * 60_000;

/** The zone the bars' times are read in: days and longer are told by their date alone. */
export const getCalendarZone = ({
  exchangeTimeZone = 'UTC',
  interval = '',
}: IndicatorConfig): string => (/[mh]$/.test(interval) ? exchangeTimeZone : 'UTC');

/** Alerts go off as the orders are filled. */
const FILLS = [
  { key: 'bought', title: '做多成交' },
  { key: 'sold', title: '做空成交' },
  { key: 'exited', title: '出場成交' },
];

const SIZE_UNITS = { 金額: 'cash', 數量: 'units', '權益 %': 'percent' } as const;
const COSTS = { custom: '自訂', market: '依市場', none: '不計' };

interface PropertyDefaults {
  capital: string;
  costs: string;
  feePercent: string;
  size: string;
  unit: keyof typeof SIZE_UNITS;
}

/**
 * The settings TradingView keeps under "Properties". Amounts are texts: the legend writes out the
 * first numbers among an indicator's settings, and those are to be the strategy's own.
 */
export const describeProperties = ({ capital, costs, feePercent, size, unit }: PropertyDefaults) =>
  ({
    capital: { default: capital, kind: 'text', label: '初始資金' },
    orderSize: { default: size, kind: 'text', label: '每次下單' },
    orderUnit: { default: unit as string, label: '下單單位', options: Object.keys(SIZE_UNITS) },
    costs: { default: costs, label: '交易成本', options: Object.values(COSTS) },
    feePercent: { default: feePercent, kind: 'text', label: '自訂：手續費 %（買賣都收）' },
    taxPercent: { default: '0', kind: 'text', label: '自訂：交易稅 %（賣出收）' },
    slippage: { default: '0', kind: 'text', label: '滑價（檔）' },
  }) satisfies Inputs;

type Properties = InputsOf<ReturnType<typeof describeProperties>>;

/** The days a strategy may open trades on. */
export const describePeriod = ({ from, to }: { from: string; to: string }) =>
  ({
    from: { default: from, kind: 'text', label: '回測起日（年-月-日）' },
    to: { default: to, kind: 'text', label: '回測迄日（年-月-日）' },
  }) satisfies Inputs;

const readAmount = (text: string): number => {
  const amount = Number(text.replaceAll(',', ''));
  return Number.isFinite(amount) ? Math.max(0, amount) : 0;
};

/** Tells whether a bar is within the days set. A day left out or misspelt sets no limit. */
export const createPeriodCheck = ({
  from,
  to,
}: {
  from: string;
  to: string;
}): ((time: number) => boolean) => {
  const start = Date.parse(from);
  const end = Date.parse(to) + DAY;
  return (time) => !(time < start) && !(time >= end);
};

/** The orders that close a position so far from its entry. A percentage of 0 is none. */
export const protect = (
  { entryPrice, side }: Position,
  { stopLoss, takeProfit }: { stopLoss: number; takeProfit: number },
  notes: { stopLoss: string; takeProfit: string },
): Decision => {
  const getPrice = (percent: number): number =>
    entryPrice * (1 + (percent / 100) * (side === 'long' ? 1 : -1));
  return {
    ...(stopLoss > 0 ? { stopLoss: { note: notes.stopLoss, price: getPrice(-stopLoss) } } : {}),
    ...(takeProfit > 0
      ? { takeProfit: { note: notes.takeProfit, price: getPrice(takeProfit) } }
      : {}),
  };
};

const readRules = (
  { capital, costs, feePercent, orderSize, orderUnit, slippage, taxPercent }: Properties,
  symbol: IndicatorConfig['symbol'],
): AccountRules => {
  const custom = { feePercent: readAmount(feePercent), taxPercent: readAmount(taxPercent) };
  const free = { feePercent: 0, taxPercent: 0 };
  const steps = readAmount(slippage);
  return {
    ...(costs === COSTS.market ? getTradingCosts(symbol ?? {}) : free),
    ...(costs === COSTS.custom ? custom : {}),
    capital: readAmount(capital),
    getSlippage: (price) => (steps > 0 ? steps * getPriceStep(symbol, price) : 0),
    pointValue: symbol?.pointValue ?? 1,
    size: {
      amount: readAmount(orderSize),
      unit: SIZE_UNITS[orderUnit as keyof typeof SIZE_UNITS],
    },
  };
};

/** A strategy on the chart: traded over the bars loaded, its orders marked as TradingView does. */
class StrategyIndicator extends IndicatorBase {
  readonly connect: IndicatorPlugin['connect'];
  override descriptor: IndicatorDescriptor;

  constructor(
    private readonly definition: StrategyDefinition,
    private readonly store: BacktestStore,
  ) {
    super();
    const { defaultStyle, fills, id, inputs, name, plots = [], shortName } = definition;
    this.connect = definition.connect;
    this.descriptor = {
      alertConditions: FILLS,
      category: STRATEGIES,
      defaultConfig: Object.fromEntries(
        Object.entries(inputs).map(([key, input]) => [key, input.default]),
      ),
      defaultStyle,
      fills,
      id,
      inputs,
      name,
      placement: 'overlay',
      plots,
      readsInterval: true,
      readsSymbol: true,
      shortName,
    };
  }

  override calculate(bars: DataSeries, config: IndicatorConfig): IndicatorOutput {
    const values = new IndicatorValueMap();
    const { instanceId, interval, symbol } = config;
    const last = bars.at(-1);
    const empty = { series: bars.map(() => null), values };
    if (!last || !symbol?.symbol || !interval) {
      return empty;
    }
    const inputs = { ...this.descriptor.defaultConfig, ...config.params };
    const plan = this.definition.plan(bars, inputs as InputsOf<Inputs>, config);
    if (!plan) {
      return { ...empty, pending: true };
    }
    const { decide, draw, lines = {}, looks = {}, note, palette } = plan;
    const rules = readRules(inputs as unknown as Properties, symbol);
    const backtest = runBacktest(bars, decide, rules);
    this.store.publish({
      backtest,
      bars: bars.length,
      capital: rules.capital,
      currency: symbol.currency ?? '',
      from: bars[0].time,
      hasDividends: symbol.type === 'stock' || symbol.type === 'etf',
      instanceId,
      lastClose: last.close,
      name: this.definition.name,
      note,
      symbol: symbol.symbol,
      timeframe: interval,
      timeZone: getCalendarZone(config),
      to: last.time,
    });

    const fills = new Set(
      backtest.orders.map(({ bar, isBuy, isEntry }) => {
        const entry = isBuy ? 'bought' : 'sold';
        return `${isEntry ? entry : 'exited'}:${bar}`;
      }),
    );
    const shown = Object.entries(lines);
    const hidden = Object.entries(looks);
    const series = bars.map(({ time }, index) => {
      const look: IndicatorValue = {};
      for (const [key, column] of hidden) {
        look[key] = column[index];
      }
      const point: IndicatorValue = Object.create(look);
      for (const [key, column] of shown) {
        if (column[index] !== undefined) {
          point[key] = column[index];
        }
      }
      for (const { key } of FILLS) {
        point[key] = fills.has(`${key}:${index}`) ? 1 : 0;
      }
      values.set(time, point);
      return point;
    });
    const marks = backtest.orders.map((order): OrderMark => ({
      ...order,
      bubble: this.definition.bubbles?.[order.note],
      high: bars[order.bar].high,
      low: bars[order.bar].low,
    }));
    return { drawings: draw?.(backtest), meta: { marks }, palette, series, values };
  }

  release({ instanceId }: IndicatorConfig): void {
    this.store.remove(instanceId);
  }

  override render(
    ctx: CanvasRenderingContext2D,
    output: IndicatorOutput,
    viewport: ViewportState,
    style: ResolvedIndicatorStyle,
    context: IndicatorRenderContext,
  ): void {
    super.render(ctx, output, viewport, style, context);
    if (context.layer === undefined || context.layer === 'front') {
      drawOrderMarks(ctx, (output.meta?.marks ?? []) as OrderMark[], viewport, context.theme);
    }
  }
}

export const createStrategy = (
  definition: StrategyDefinition,
  store: BacktestStore,
): IndicatorPlugin => new StrategyIndicator(definition, store);
