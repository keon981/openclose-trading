import {
  ta,
  type DataSeries,
  type DefinedIndicatorInput,
  type IndicatorConfig,
  type IndicatorPlot,
} from '@tradecanvas/chart';
import type { Decision, Position } from '../market/backtest.ts';
import { calculateKd } from '../market/kd.ts';
import { AVERAGE_TYPES, calculateAverage, getColumns, type Columns } from './moving-average.ts';
import {
  createPeriodCheck,
  describePeriod,
  describeProperties,
  protect,
  type StrategyPlan,
} from './strategy-indicator.ts';
import { showStatus } from './strategy-status.ts';

type Line = (number | undefined)[];

/** When to go long and short, and when to leave either without turning round. */
export interface Signals {
  leaveLong?: boolean[];
  leaveShort?: boolean[];
  lines?: Record<string, Line>;
  long: boolean[];
  short: boolean[];
}

interface ClassicStrategy {
  id: string;
  inputs: Record<string, DefinedIndicatorInput>;
  name: string;
  plots?: IndicatorPlot[];
  read: (columns: Columns, inputs: IndicatorConfig['params']) => Signals;
  shortName: string;
}

const describeLength = (length: number, label: string): DefinedIndicatorInput => ({
  default: length,
  kind: 'int',
  label,
  min: 1,
});

/** The rules of TradingView's own strategies of the same names, on the indicators as used here. */
const RULES: ClassicStrategy[] = [
  {
    id: 'ma-cross-strategy',
    inputs: {
      fast: describeLength(5, '短均線'),
      slow: describeLength(20, '長均線'),
      type: { default: 'SMA', label: '均線類型', options: AVERAGE_TYPES },
    },
    name: '均線交叉策略',
    plots: [
      { color: 0, key: 'fast', title: '短均線' },
      { color: 1, key: 'slow', title: '長均線' },
    ],
    read(columns, { fast, slow, type }) {
      const average = (length: number): Line =>
        calculateAverage(columns, { length, source: '收盤價', type: String(type) });
      const lines = { fast: average(Number(fast)), slow: average(Number(slow)) };
      return {
        lines,
        long: ta.crossover(lines.fast, lines.slow),
        short: ta.crossunder(lines.fast, lines.slow),
      };
    },
    shortName: '均線交叉',
  },
  {
    id: 'kd-strategy',
    inputs: {
      period: describeLength(9, 'RSV 天數'),
      kSmoothing: describeLength(3, 'K 平滑'),
      dSmoothing: describeLength(3, 'D 平滑'),
      oversold: { default: 20, kind: 'number', label: '黃金交叉時 K 低於', max: 100, min: 0 },
      overbought: { default: 80, kind: 'number', label: '死亡交叉時 K 高於', max: 100, min: 0 },
    },
    name: 'KD 交叉策略（台灣算法）',
    read(columns, inputs) {
      const { d, k } = calculateKd(columns, {
        dSmoothing: Number(inputs.dSmoothing),
        kSmoothing: Number(inputs.kSmoothing),
        period: Number(inputs.period),
      });
      const up = ta.crossover(k, d);
      const down = ta.crossunder(k, d);
      return {
        long: k.map((value, index) => up[index] && Number(value) < Number(inputs.oversold)),
        short: k.map((value, index) => down[index] && Number(value) > Number(inputs.overbought)),
      };
    },
    shortName: 'KD 交叉',
  },
  {
    id: 'macd-strategy',
    inputs: {
      fast: describeLength(12, '快線'),
      slow: describeLength(26, '慢線'),
      signal: describeLength(9, '訊號線'),
    },
    name: 'MACD 交叉策略',
    read({ close }, { fast, signal, slow }) {
      const { histogram } = ta.macd(close, Number(fast), Number(slow), Number(signal));
      return { long: ta.crossover(histogram, 0), short: ta.crossunder(histogram, 0) };
    },
    shortName: 'MACD 交叉',
  },
  {
    id: 'rsi-strategy',
    inputs: {
      length: describeLength(14, 'RSI 長度'),
      oversold: { default: 30, kind: 'number', label: '上穿就做多', max: 100, min: 0 },
      overbought: { default: 70, kind: 'number', label: '下穿就做空', max: 100, min: 0 },
    },
    name: 'RSI 超買超賣策略',
    read({ close }, { length, overbought, oversold }) {
      const rsi = ta.rsi(close, Number(length));
      return {
        long: ta.crossover(rsi, Number(oversold)),
        short: ta.crossunder(rsi, Number(overbought)),
      };
    },
    shortName: 'RSI 策略',
  },
  {
    id: 'bollinger-strategy',
    inputs: {
      length: describeLength(20, '長度'),
      width: { default: 2, kind: 'number', label: '標準差倍數', min: 0.1, step: 0.1 },
    },
    name: '布林通道策略',
    plots: [
      { color: 0, key: 'upper', title: '上軌' },
      { color: 1, key: 'middle', title: '中軌' },
      { color: 0, key: 'lower', title: '下軌' },
    ],
    read({ close }, { length, width }) {
      const { lower, middle, upper } = ta.bollinger(close, Number(length), Number(width));
      return {
        lines: { lower, middle, upper },
        long: ta.crossover(close, lower),
        short: ta.crossunder(close, upper),
      };
    },
    shortName: '布林策略',
  },
  {
    id: 'channel-strategy',
    inputs: {
      entry: describeLength(20, '進場：突破幾根的高低點'),
      exit: describeLength(10, '出場：跌破幾根的低點'),
    },
    name: '通道突破策略（唐奇安）',
    plots: [
      { color: 0, key: 'upper', title: '進場上緣' },
      { color: 0, key: 'lower', title: '進場下緣' },
      { color: 1, key: 'leaveShort', lineStyle: 'dashed', title: '空單出場' },
      { color: 1, key: 'leaveLong', lineStyle: 'dashed', title: '多單出場' },
    ],
    read({ close, high, low }, { entry, exit }) {
      /** The bars before each: one cannot break its own high. */
      const before = (line: Line): Line => line.map((_value, index) => line[index - 1]);
      const lines = {
        leaveLong: before(ta.lowest(low, Number(exit))),
        leaveShort: before(ta.highest(high, Number(exit))),
        lower: before(ta.lowest(low, Number(entry))),
        upper: before(ta.highest(high, Number(entry))),
      };
      const isOver = (line: Line): boolean[] =>
        close.map((price, index) => price > (line[index] ?? Infinity));
      const isUnder = (line: Line): boolean[] =>
        close.map((price, index) => price < (line[index] ?? -Infinity));
      return {
        leaveLong: isUnder(lines.leaveLong),
        leaveShort: isOver(lines.leaveShort),
        lines,
        long: isOver(lines.upper),
        short: isUnder(lines.lower),
      };
    },
    shortName: '通道突破',
  },
];

export const DIRECTIONS = { both: '多空都做', long: '只做多', short: '只做空' };

export const COMMON_INPUTS = {
  direction: { default: DIRECTIONS.both, label: '方向', options: Object.values(DIRECTIONS) },
  takeProfit: { default: '0', kind: 'text', label: '停利 %（0＝不設）' },
  stopLoss: { default: '0', kind: 'text', label: '停損 %（0＝不設）' },
  ...describePeriod({ from: '', to: '' }),
  ...describeProperties({
    capital: '1,000,000',
    costs: '依市場',
    feePercent: '0',
    size: '100',
    unit: '權益 %',
  }),
} satisfies Record<string, DefinedIndicatorInput>;

export const planTrades = (
  bars: DataSeries,
  { leaveLong, leaveShort, lines, long, short }: Signals,
  inputs: Record<'direction' | 'from' | 'stopLoss' | 'takeProfit' | 'to', string>,
): StrategyPlan => {
  const isInPeriod = createPeriodCheck(inputs);
  const percents = {
    stopLoss: Number(inputs.stopLoss) || 0,
    takeProfit: Number(inputs.takeProfit) || 0,
  };

  const readSignals = (index: number, position: Position | null): Decision => {
    if (!isInPeriod(bars[index].time)) {
      return {};
    }
    if (long[index] && inputs.direction !== DIRECTIONS.short) {
      return { enter: { note: '做多', side: 'long' } };
    }
    if (short[index] && inputs.direction !== DIRECTIONS.long) {
      return { enter: { note: '做空', side: 'short' } };
    }
    const isLeaving =
      position?.side === 'long'
        ? leaveLong?.[index] || short[index]
        : leaveShort?.[index] || long[index];
    return position && isLeaving ? { exit: { note: '出場', side: position.side } } : {};
  };

  return {
    decide: (index, position) => ({
      ...readSignals(index, position),
      ...(position ? protect(position, percents, { stopLoss: '停損', takeProfit: '停利' }) : {}),
    }),
    lines,
  };
};

export const CLASSIC_STRATEGIES = RULES.map(({ inputs, read, ...descriptor }) =>
  showStatus<typeof COMMON_INPUTS>({
    ...descriptor,
    inputs: { ...inputs, ...COMMON_INPUTS },
    plan: (bars, values, { params }) =>
      planTrades(bars, read(getColumns(bars), { ...values, ...params }), values),
  }),
);
