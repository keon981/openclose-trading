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
  type MarginRule,
  type Order,
  type Position,
  type Strategy,
} from '../market/backtest.ts';
import { paysDividends } from '../market/dividends.ts';
import { getTradingCosts } from '../market/trading-costs.ts';
import { getFuturesMargin } from '../market/taiwan-futures.ts';
import { isTaiwanSecurityType, type InstrumentType } from '../market/types.ts';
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
  /** For one that keeps something for each instance: lets go of one that is gone. */
  release?: IndicatorPlugin['release'];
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
  '當前資金水位 %': 'percent',
  '初始資金 %': 'capital',
  金額: 'cash',
  數量: 'units',
} as const;
const UNKNOWN_WORTH = '合約乘數不明，每點以 1 計';
const ROUNDINGS = {
  lot: '台股整張（1,000 股）',
  none: '不限制（允許小數）',
  unit: '依市場（整股／整口）',
};
const TAIWAN_LOT = 1000;
const MARGINS = { custom: '自訂百分比 %', market: '依市場預設', none: '關閉' };
const FULL_MARGIN = '100';
const MAINTENANCE_MARGIN = '75';
const COSTS = { custom: '自訂', market: '依市場', none: '不計' };

interface PropertyDefaults {
  capital: string;
  costs: string;
  feePercent: string;
}

/** The first and the last day to test on, as a date field writes them. */
export const PERIOD_INPUTS = {
  startDate: { default: '2015-01-01', kind: 'text', label: '開始日' },
  endDate: { default: '', kind: 'text', label: '結束日（空白＝最新）' },
} satisfies Inputs;

/**
 * The settings TradingView keeps under "Properties", after the days to test on. The settings from
 * these on have a tab to themselves, so a strategy lists what it reads the market by before them.
 * Amounts are texts: the legend writes out the first numbers among an indicator's settings, and those
 * are to be the strategy's own. Every trade is for the same share of what the account is worth by
 * then, unless it is set otherwise.
 */
export const describeProperties = ({
  capital = '1,000,000',
  costs = COSTS.market,
  feePercent = '0',
}: Partial<PropertyDefaults> = {}) =>
  ({
    ...PERIOD_INPUTS,
    capital: { default: capital, kind: 'text', label: '初始資金' },
    tradeSize: { default: '15', kind: 'text', label: '每次下單' },
    tradeUnit: { default: '當前資金水位 %', label: '下單單位', options: Object.keys(SIZE_UNITS) },
    orderRounding: {
      default: ROUNDINGS.none,
      label: '數量取整',
      options: [ROUNDINGS.none, ROUNDINGS.unit, ROUNDINGS.lot],
    },
    marginMode: {
      default: MARGINS.none,
      label: '保證金',
      options: [MARGINS.none, MARGINS.market, MARGINS.custom],
    },
    marginPercent: { default: FULL_MARGIN, kind: 'text', label: '自訂：原始保證金 %' },
    maintenanceMarginPercent: {
      default: MAINTENANCE_MARGIN,
      kind: 'text',
      label: '自訂：維持保證金 %（不超過原始）',
    },
    costs: { default: costs, label: '交易成本', options: Object.values(COSTS) },
    feePercent: { default: feePercent, kind: 'text', label: '手續費 %（自訂與期貨，買賣都收）' },
    taxPercent: { default: '0', kind: 'text', label: '自訂：交易稅 %（賣出收，台指期買賣都收）' },
    slippage: { default: '0', kind: 'text', label: '滑價（檔）' },
  }) satisfies Inputs;

type Properties = InputsOf<ReturnType<typeof describeProperties>>;

const readAmount = (text: string): number => {
  const amount = Number(text.replaceAll(',', ''));
  return Number.isFinite(amount) ? Math.max(0, amount) : 0;
};

/** Where the bars of the days set start and end. A day left out sets no limit. */
const findPeriod = (
  bars: DataSeries,
  { endDate, startDate }: Pick<Properties, 'endDate' | 'startDate'>,
): [start: number, end: number] => {
  const from = Date.parse(startDate);
  const until = Date.parse(endDate) + DAY;
  const start = bars.findIndex(({ time }) => !(time < from));
  const end = bars.findIndex(({ time }) => time >= until);
  return [start < 0 ? bars.length : start, end < 0 ? bars.length : end];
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

/** The least that can be traded of a symbol, unless fractions are allowed. */
const readLotSize = (
  { orderRounding }: Properties,
  symbol: IndicatorConfig['symbol'],
): number | undefined => {
  const isRounded = orderRounding === ROUNDINGS.unit || orderRounding === ROUNDINGS.lot;
  if (!isRounded || symbol?.type === 'crypto') {
    return undefined;
  }
  const isTaiwanSecurity = symbol?.currency === 'TWD' && isTaiwanSecurityType(symbol.type);
  return orderRounding === ROUNDINGS.lot && isTaiwanSecurity ? TAIWAN_LOT : 1;
};

/** The market sets its margins on Taiwan's futures alone here. The rest is paid for in full. */
const readMargin = (
  { maintenanceMarginPercent, marginMode, marginPercent }: Properties,
  symbol: IndicatorConfig['symbol'],
): AccountRules['margin'] => {
  const toPercents = (initial: number, maintenance: number) => ({
    initial: { kind: 'percent', percent: initial } satisfies MarginRule,
    maintenance: { kind: 'percent', percent: Math.min(initial, maintenance) } satisfies MarginRule,
  });
  if (marginMode === MARGINS.custom) {
    return toPercents(readAmount(marginPercent), readAmount(maintenanceMarginPercent));
  }
  if (marginMode !== MARGINS.market) {
    return undefined;
  }
  const futures = getFuturesMargin(symbol?.symbol ?? '');
  return futures
    ? {
        initial: { amount: futures.initial, kind: 'fixed' },
        maintenance: { amount: futures.maintenance, kind: 'fixed' },
      }
    : toPercents(readAmount(FULL_MARGIN), readAmount(MAINTENANCE_MARGIN));
};

const readRules = (properties: Properties, symbol: IndicatorConfig['symbol']): AccountRules => {
  const { capital, costs, feePercent, slippage, taxPercent, tradeSize, tradeUnit } = properties;
  const usual = getTradingCosts(symbol ?? {});
  const fee = readAmount(feePercent);
  const custom = { feePercent: fee, taxPercent: readAmount(taxPercent) };
  const free = { feePercent: 0, taxPercent: 0 };
  const steps = readAmount(slippage);
  return {
    ...(costs === COSTS.market ? usual : free),
    // The market sets the tax on futures, but every broker its own fee.
    ...(costs === COSTS.market && symbol?.type === 'futures' ? { feePercent: fee } : {}),
    ...(costs === COSTS.custom ? custom : {}),
    isBuyTaxed: usual.isBuyTaxed,
    capital: readAmount(capital),
    getSlippage: (price) => (steps > 0 ? steps * getPriceStep(symbol, price) : 0),
    lotSize: readLotSize(properties, symbol),
    margin: readMargin(properties, symbol),
    pointValue: symbol?.pointValue ?? 1,
    size: {
      amount: readAmount(tradeSize),
      // A layout may still hold a name the unit no longer goes by, such as 權益 %.
      unit: SIZE_UNITS[tradeUnit as keyof typeof SIZE_UNITS] ?? 'percent',
    },
  };
};

/** A strategy on the chart, traded over its period. The bars before that are there to warm up on. */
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
    const empty = { series: bars.map(() => null), values };
    if (bars.length === 0 || !symbol?.symbol || !interval) {
      return empty;
    }
    const inputs = { ...this.descriptor.defaultConfig, ...config.params };
    const shown = this.indicator?.calculate(bars, config);
    const plan = this.definition.plan(bars, inputs as InputsOf<Inputs>, config, shown);
    if (!plan) {
      return { ...empty, pending: true };
    }
    const { decide, draw, lines = {}, looks = {}, mark, note, palette } = plan;
    const properties = inputs as unknown as Properties;
    const rules = readRules(properties, symbol);
    const [start, end] = findPeriod(bars, properties);
    const period = bars.slice(start, end);
    const backtest = runBacktest(
      period,
      (index, position) => decide(start + index, position),
      rules,
    );
    const isWorthKnown = symbol.type !== 'futures' || symbol.pointValue !== undefined;
    const result: StrategyResult = {
      backtest,
      bars: period.length,
      barsBefore: start,
      capital: rules.capital,
      currency: symbol.currency ?? '',
      firstOpen: period.at(0)?.open ?? 0,
      from: period.at(0)?.time,
      // The chart knows no market. What pays none is told by its type, wherever it trades.
      hasDividends: paysDividends({
        market: symbol.currency === 'TWD' ? 'tw' : 'us',
        type: symbol.type as InstrumentType,
      }),
      hasStart: !Number.isNaN(Date.parse(properties.startDate)),
      instanceId,
      lastClose: period.at(-1)?.close ?? 0,
      name: this.definition.name,
      note: isWorthKnown ? note : [note, UNKNOWN_WORTH].filter(Boolean).join('，'),
      symbol: symbol.symbol,
      timeframe: interval,
      timeZone: getCalendarZone(config),
      to: period.at(-1)?.time,
    };
    this.store.publish(result);

    const orders = backtest.orders.map((order) => ({ ...order, bar: start + order.bar }));
    const fills = Map.groupBy(orders, ({ bar }) => bar);
    const drawn = Object.entries(lines);
    const hidden = Object.entries(looks);
    const series = bars.map(({ time }, index) => {
      const point: IndicatorValue = { ...shown?.series?.[index], bought: 0, exited: 0, sold: 0 };
      for (const { isBuy, isEntry } of fills.get(index) ?? []) {
        const entry = isBuy ? 'bought' : 'sold';
        point[isEntry ? entry : 'exited'] = 1;
      }
      for (const [key, column] of drawn) {
        if (column[index] !== undefined) {
          point[key] = column[index];
        }
      }
      for (const [key, column] of hidden) {
        // Read by its key, but not listed with the others.
        Object.defineProperty(point, key, { value: column[index] });
      }
      values.set(time, point);
      return point;
    });
    return {
      drawings: [...(shown?.drawings ?? []), ...(draw?.(result) ?? [])],
      meta: {
        marks: mark?.(orders).map((order) => ({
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

  release(config: IndicatorConfig): void {
    this.definition.release?.(config);
    this.store.remove(config.instanceId);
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
