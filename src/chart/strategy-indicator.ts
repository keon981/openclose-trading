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
  type Decision,
  type Order,
  type Position,
  type Strategy,
} from '../market/backtest.ts';
import { getTradingCosts } from '../market/trading-costs.ts';
import type { BacktestStore, StrategyResult } from './backtest-store.ts';
import type { ChartContext } from './chart-context.ts';
import { getPriceStep } from './market-rules.ts';
import { drawOrderMarks, type OrderMark } from './order-marks.ts';

type Column = (number | undefined)[];
type Inputs = Record<string, DefinedIndicatorInput>;

/** What a strategy makes of the bars. */
export interface StrategyPlan {
  decide: Strategy;
  /** What it draws besides its lines and its orders. */
  draw?: (result: StrategyResult) => IndicatorDrawing[];
  /** What its plots are drawn from, bar by bar. */
  lines?: Record<string, Column>;
  /** The orders it points out on the chart. */
  mark?: (orders: Order[]) => OrderMark[];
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
  /** For one that loads something of its own: the chart is what calculates it again. */
  connect?: IndicatorPlugin['connect'];
  /** For the strategy version of an indicator: it has all its settings, alerts and drawings. */
  indicator?: (context: ChartContext) => IndicatorPlugin;
  inputs: Own;
  /** Null until what it needs is in. `shown` is what its indicator made of the bars. */
  plan(
    bars: DataSeries,
    inputs: InputsOf<Own>,
    config: IndicatorConfig,
    shown?: IndicatorOutput,
  ): StrategyPlan | null;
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

const SIZE_UNITS = {
  '初始資金 %': 'capital',
  金額: 'cash',
  數量: 'units',
  '權益 %': 'percent',
} as const;
const COSTS = { custom: '自訂', market: '依市場', none: '不計' };

interface PropertyDefaults {
  capital: string;
  costs: string;
  feePercent: string;
}

/**
 * The settings TradingView keeps under "Properties". Amounts are texts: the legend writes out the
 * first numbers among an indicator's settings, and those are to be the strategy's own. Every trade is
 * for the same money, a share of the initial capital, unless it is set otherwise.
 */
export const describeProperties = ({ capital, costs, feePercent }: PropertyDefaults) =>
  ({
    capital: { default: capital, kind: 'text', label: '初始資金' },
    entrySize: { default: '15', kind: 'text', label: '每次下單' },
    entryUnit: { default: '初始資金 %', label: '下單單位', options: Object.keys(SIZE_UNITS) },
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
  { capital, costs, entrySize, entryUnit, feePercent, slippage, taxPercent }: Properties,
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
      amount: readAmount(entrySize),
      unit: SIZE_UNITS[entryUnit as keyof typeof SIZE_UNITS],
    },
  };
};

/** A strategy on the chart, traded over the bars loaded. */
class StrategyIndicator extends IndicatorBase {
  readonly connect: IndicatorPlugin['connect'];
  override descriptor: IndicatorDescriptor;
  private readonly indicator?: IndicatorPlugin;

  constructor(
    private readonly definition: StrategyDefinition,
    private readonly store: BacktestStore,
    context: ChartContext,
  ) {
    super();
    const { fills, id, inputs, name, plots = [], shortName } = definition;
    this.connect = definition.connect;
    this.indicator = definition.indicator?.(context);
    const shown = this.indicator?.descriptor;
    this.descriptor = {
      alertConditions: [...(shown?.alertConditions ?? []), ...FILLS],
      category: STRATEGIES,
      defaultConfig: {
        ...shown?.defaultConfig,
        ...Object.fromEntries(Object.entries(inputs).map(([key, input]) => [key, input.default])),
      },
      defaultStyle: definition.defaultStyle ?? shown?.defaultStyle,
      fills,
      id,
      inputs: { ...shown?.inputs, ...inputs },
      name,
      placement: 'overlay',
      plots: [...(shown?.plots ?? []), ...plots],
      readsChartColors: true,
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
    const shown = this.indicator?.calculate(bars, config);
    const plan = this.definition.plan(bars, inputs as InputsOf<Inputs>, config, shown);
    if (!plan) {
      return { ...empty, pending: true };
    }
    const { decide, draw, lines = {}, looks = {}, mark, note, palette } = plan;
    const rules = readRules(inputs as unknown as Properties, symbol);
    const backtest = runBacktest(bars, decide, rules);
    const result: StrategyResult = {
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
    };
    this.store.publish(result);

    const fills = new Set(
      backtest.orders.map(({ bar, isBuy, isEntry }) => {
        const entry = isBuy ? 'bought' : 'sold';
        return `${isEntry ? entry : 'exited'}:${bar}`;
      }),
    );
    const drawn = Object.entries(lines);
    const hidden = Object.entries(looks);
    const series = bars.map(({ time }, index) => {
      const look: IndicatorValue = {};
      for (const [key, column] of hidden) {
        look[key] = column[index];
      }
      const point: IndicatorValue = Object.assign(Object.create(look), shown?.series?.[index]);
      for (const [key, column] of drawn) {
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
    return {
      drawings: [...(shown?.drawings ?? []), ...(draw?.(result) ?? [])],
      meta: {
        marks: mark?.(backtest.orders).map((order) => ({
          ...order,
          written: [order.bar - 1, order.bar]
            .filter((bar) => this.isWrittenAt(shown?.series?.[bar], order.isBuy))
            .map((bar) => bars[bar]),
        })),
      },
      palette: palette ?? shown?.palette,
      series,
      values,
    };
  }

  release({ instanceId }: IndicatorConfig): void {
    this.store.remove(instanceId);
  }

  /** Whether its indicator writes at a bar, on the side where buys or sales are drawn. */
  private isWrittenAt(point: IndicatorValue | null | undefined, isBuy: boolean): boolean {
    const side = isBuy ? 'belowBar' : 'aboveBar';
    return (this.indicator?.descriptor.plots ?? []).some(
      ({ key, position, text }) => text && position === side && point?.[key] !== undefined,
    );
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
  context: ChartContext,
): IndicatorPlugin => new StrategyIndicator(definition, store, context);
