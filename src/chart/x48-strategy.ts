/*
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of
 * the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Ported to TypeScript from the Pine Scripts "X48 - Strategy | MA Multi Type Cross + TPSL + Swing +
 * Surfing&Diving| Future&Spot | V.3.6" and "X48_LibaryStrategyStatus", © X4815162342:
 * https://tw.tradingview.com/script/Vg4LmYYm-X48-LibaryStrategyStatus/
 */
import {
  ta,
  type DataSeries,
  type DefinedIndicatorInput,
  type IndicatorConfig,
  type IndicatorPlot,
  type IndicatorTableDrawing,
  type InputsOf,
} from '@tradecanvas/chart';
import type { Backtest, Decision, Position } from '../market/backtest.ts';
import { summarizeTrades } from '../market/backtest-report.ts';
import { AVERAGE_SOURCES, calculateAverage, getColumns } from './moving-average.ts';
import { fade } from './snr-colors.ts';
import {
  createPeriodCheck,
  describePeriod,
  describeProperties,
  getCalendarZone,
  protect,
  type StrategyDefinition,
  type StrategyPlan,
} from './strategy-indicator.ts';

type Column = (number | undefined)[];

/** Pine's own colours. */
const AQUA = '#00bcd4';
const BLACK = '#363a45';
const BLUE = '#2962ff';
const GREEN = '#4caf50';
const LIME = '#00e676';
const MAROON = '#880e4f';
const ORANGE = '#ff9800';
const PURPLE = '#9c27b0';
const RED = '#ff5252';
const SILVER = '#b2b5be';
const WHITE = '#ffffff';
const YELLOW = '#ffeb3b';

/** What the bars, the fills and the lines not shown are painted in. */
const PALETTE = [LIME, RED, YELLOW, BLUE, WHITE, 'transparent'];
const [IN_LIME, IN_RED, IN_YELLOW, IN_BLUE, IN_WHITE, UNSEEN] = PALETTE.keys();

const AVERAGE_TYPES = ['SMA', 'EMA', 'WMA', 'HMA', 'RMA', 'VWMA'];
const TABLE_POSITIONS: Record<string, IndicatorTableDrawing['position']> = {
  右上: 'top-right',
  右中: 'middle-right',
  右下: 'bottom-right',
  中上: 'top-center',
  正中: 'middle-center',
  中下: 'bottom-center',
  左中: 'middle-left',
  左下: 'bottom-left',
};
const TABLE_SIZES: Record<string, number> = { 自動: 13, 極小: 10, 小: 11, 標準: 13 };
/** Closes of the month so far and of the four before it. */
const TRAILING_MONTHS = 5;

const INPUTS = {
  isSpotOnly: { default: false, label: '現貨模式（只做多）' },
  source: { default: '收盤價', label: '均線來源', options: AVERAGE_SOURCES },
  isFastShown: { default: true, label: '顯示快線' },
  isSlowShown: { default: true, label: '顯示慢線' },
  fastLength: { default: 18, kind: 'int', label: '快線長度', min: 1 },
  fastType: { default: 'EMA', label: '快線類型', options: AVERAGE_TYPES },
  isMiddleUsed: { default: false, label: '中線模式（跌破中線就平多）' },
  middleLength: { default: 24, kind: 'int', label: '中線長度', min: 1 },
  middleType: { default: 'EMA', label: '中線類型', options: AVERAGE_TYPES },
  slowLength: { default: 34, kind: 'int', label: '慢線長度', min: 1 },
  slowType: { default: 'EMA', label: '慢線類型', options: AVERAGE_TYPES },
  isRsiMarked: { default: false, label: '標出 RSI 訊號（⏰ ☀️）' },
  rsiLength: { default: 14, kind: 'int', label: 'RSI 長度', min: 1 },
  rsiOverbought: { default: 70, kind: 'number', label: 'RSI 超買' },
  rsiOversold: { default: 30, kind: 'number', label: 'RSI 超賣' },
  isMacdMarked: { default: false, label: '標出 MACD 交叉（💎）' },
  macdFast: { default: 12, kind: 'int', label: 'MACD 快線', min: 1 },
  macdSlow: { default: 26, kind: 'int', label: 'MACD 慢線', min: 1 },
  macdSignal: { default: 18, kind: 'int', label: 'MACD 訊號線', min: 1 },
  isSurfShown: { default: false, label: '衝浪與潛水線（Surfing & Diving）' },
  isSurfMarked: { default: false, label: '標出衝浪訊號（🏄）' },
  isProtected: { default: true, label: '自動停利停損（0＝不設）' },
  takeProfitLong: { default: 0, kind: 'number', label: '多單停利 %', min: 0 },
  takeProfitShort: { default: 0, kind: 'number', label: '空單停利 %', min: 0 },
  stopLoss: { default: 0, kind: 'number', label: '停損 %', min: 0 },
  isCallbackUsed: { default: false, label: '回檔出場（Callback）' },
  callbackLength: { default: 5, kind: 'int', label: '回檔：看幾根 K 線', max: 1000, min: 1 },
  callbackPercent: { default: 25, kind: 'number', label: '回檔幅度 %', max: 999.99, min: 0.01 },
  ...describePeriod({ from: '1945-01-01', to: '2074-01-01' }),
  barSource: { default: 'OHLC4', label: 'K 棒上色來源', options: AVERAGE_SOURCES },
  isSwingShown: { default: true, label: '波段高低點' },
  swingLeft: { default: 6, kind: 'int', label: '波段左側 K 線數', min: 1 },
  swingRight: { default: 6, kind: 'int', label: '波段右側 K 線數', min: 1 },
  isStopShown: { default: true, label: '最近低點停損線' },
  isTrailingShown: { default: false, label: '移動停利停損線' },
  isPainted: { default: true, label: '均線間填色' },
  isTableShown: { default: true, label: '績效表' },
  tablePosition: { default: '中下', label: '績效表位置', options: Object.keys(TABLE_POSITIONS) },
  tableSize: { default: '自動', label: '績效表字級', options: Object.keys(TABLE_SIZES) },
  tableColor: { default: BLUE, kind: 'color', label: '績效表標題底色' },
  ...describeProperties({
    capital: '200',
    costs: '自訂',
    feePercent: '0.1',
    size: '20',
    unit: '金額',
  }),
} satisfies Record<string, DefinedIndicatorInput>;

type Inputs = InputsOf<typeof INPUTS>;

/** What is drawn, in the script's order, each in its own colour. */
const DRAWN: (Omit<IndicatorPlot, 'color'> & { hex: string })[] = [
  { hex: LIME, key: 'paint', kind: 'barColor', paletteBy: 'paint', title: 'K 棒上色' },
  { hex: RED, key: 'fast', paletteBy: 'fastTone', title: '快線', width: 2 },
  { hex: BLUE, key: 'middle', title: '中線', width: 2 },
  { hex: YELLOW, key: 'slow', paletteBy: 'slowTone', title: '慢線', width: 2 },
  { breakOn: 'highEarlyTurn', hex: MAROON, key: 'highEarly', title: '波段高點', width: 1 },
  { breakOn: 'lowEarlyTurn', hex: GREEN, key: 'lowEarly', title: '波段低點', width: 1 },
  { breakOn: 'highTurn', hex: MAROON, key: 'high', title: '波段高點（確認後）', width: 1 },
  { breakOn: 'lowTurn', hex: GREEN, key: 'low', title: '波段低點（確認後）', width: 1 },
  { hex: `${ORANGE}80`, key: 'stop', title: '停損線', trackPrice: true, width: 2 },
  { hex: LIME, key: 'trailing', kind: 'step', title: '移動停利停損線', width: 2 },
  { hex: '#6eb0ffcc', key: 'surf', kind: 'step', title: '衝浪 EMA 21', width: 1 },
  { hex: AQUA, key: 'surfHigh', kind: 'dots', title: '衝浪高 34', width: 1 },
  { hex: SILVER, key: 'surfClose', kind: 'dots', title: '衝浪收 34', width: 1 },
  { hex: BLUE, key: 'surfLow', kind: 'dots', title: '衝浪低 34', width: 1 },
  { hex: PURPLE, key: 'diveShort', title: '潛水 EMA 144', width: 2 },
  { hex: '#ff00ff', key: 'diveLong', title: '潛水 EMA 233', width: 2 },
  ...[
    { char: '⏰', key: 'rsiUp', position: 'belowBar' as const, title: 'RSI 上穿超買' },
    { char: '☀️', key: 'rsiDown', position: 'aboveBar' as const, title: 'RSI 下穿超賣' },
    { char: '💎', key: 'macdUp', position: 'belowBar' as const, title: 'MACD 上穿' },
    { char: '💎', key: 'macdDown', position: 'aboveBar' as const, title: 'MACD 下穿' },
  ].map((mark) => ({ ...mark, hex: YELLOW, kind: 'markers' as const })),
  ...[
    { key: 'surfUp', position: 'belowBar' as const, text: '🏄‍♂️', title: '站上衝浪線' },
    { key: 'surfDown', position: 'aboveBar' as const, text: '🏄', title: '跌破衝浪線' },
  ].map((mark) => ({ ...mark, hex: BLUE, kind: 'markers' as const, shape: 'xCross' as const })),
];

const keepWhere = (column: Column, isKept: (index: number) => boolean): Column =>
  column.map((value, index) => (isKept(index) ? value : undefined));

/** Numbers the stretches a line stays on one value for, so that it breaks between them. */
const countTurns = (column: Column): Column => {
  let turns = 0;
  return column.map((value, index) => {
    if (index > 0 && column[index - 1] !== undefined && value !== column[index - 1]) {
      turns += 1;
    }
    return turns;
  });
};

/** The price of each bar's pivot, `right` bars back, where there is one. */
const findPivots = (prices: number[], left: number, right: number, sign: 1 | -1): Column =>
  prices.map((_price, index) => {
    const at = index - right;
    if (at < left) {
      return undefined;
    }
    const peak = prices[at] * sign;
    const isHighest =
      prices.slice(at - left, at).every((price) => price * sign <= peak) &&
      prices.slice(at + 1, index + 1).every((price) => price * sign < peak);
    return isHighest ? prices[at] : undefined;
  });

const carryForward = (column: Column): Column => {
  let latest: number | undefined;
  return column.map((value) => {
    latest = value ?? latest;
    return latest;
  });
};

const shift = (column: Column, by: number): Column =>
  column.map((_value, index) => column[index + by]);

const averageMonths = (bars: DataSeries, config: IndicatorConfig): Column => {
  const calendar = new Intl.DateTimeFormat('en-CA', {
    month: '2-digit',
    timeZone: getCalendarZone(config),
    year: 'numeric',
  });
  const closes: number[] = [];
  let current = '';
  const months = bars.map(({ close, time }) => {
    const month = calendar.format(time);
    if (month === current) {
      closes.pop();
    }
    current = month;
    return closes.push(close);
  });
  // As the script reads it, a month's bars know the close the month will have.
  return months.map((count) =>
    count < TRAILING_MONTHS
      ? undefined
      : closes.slice(count - TRAILING_MONTHS, count).reduce((sum, close) => sum + close, 0) /
        TRAILING_MONTHS,
  );
};

const drawTable = (
  { capital, tableColor, tablePosition, tableSize }: Inputs,
  { maxDrawdown, trades }: Backtest,
): IndicatorTableDrawing => {
  const { count, losses, netProfit, profitFactor, wins, winRate } = summarizeTrades(trades);
  const write = (value: number, digits = 2): string =>
    value.toLocaleString('en-US', { maximumFractionDigits: digits });
  const tone = netProfit < 0 ? RED : WHITE;
  const share = (netProfit / Number(capital.replaceAll(',', ''))) * 100;
  const columns = [
    { text: `${write(netProfit)}\n${write(share)} %`, title: 'Netprofit', tone },
    { text: `${write(count)}\nW: ${wins} | L: ${losses}`, title: 'CloseTrade', tone: WHITE },
    { text: winRate === null ? '—' : `${write(winRate)} %`, title: 'Win', tone: WHITE },
    { text: profitFactor === null ? '—' : write(profitFactor, 3), title: 'Factor', tone },
    { text: write(maxDrawdown), title: 'Drawdown', tone: RED },
  ];
  const size = TABLE_SIZES[tableSize];
  return {
    borderColor: BLACK,
    cells: columns.flatMap(({ text, title, tone: textColor }, column) => [
      { color: fade(tableColor, 80), column, row: 0, size, text: title, textColor: WHITE },
      { color: fade(BLACK, 30), column, row: 1, size, text, textColor },
    ]),
    columns: columns.length,
    kind: 'table',
    position: TABLE_POSITIONS[tablePosition],
    rows: 2,
  };
};

const plan = (bars: DataSeries, inputs: Inputs, config: IndicatorConfig): StrategyPlan => {
  const columns = getColumns(bars);
  const { close, high, low } = columns;
  const average = (type: string, length: number, source = inputs.source): Column =>
    calculateAverage(columns, { length, source, type: type === 'RMA' ? 'SMMA (RMA)' : type });
  /** An average of one bar is the price itself. */
  const price = average('SMA', 1);

  const fast = average(inputs.fastType, inputs.fastLength);
  const middle = average(inputs.middleType, inputs.middleLength);
  const slow = average(inputs.slowType, inputs.slowLength);
  const isInPeriod = createPeriodCheck(inputs);
  const periods = bars.map(({ time }) => isInPeriod(time));
  const crossedUp = ta.crossover(fast, slow).map((is, index) => is && periods[index]);
  const crossedDown = ta.crossunder(fast, slow).map((is, index) => is && periods[index]);
  const crossedMiddle = ta.crossunder(fast, middle).map((is, index) => is && periods[index]);
  const callbackShare = inputs.callbackPercent / 100;
  const highest = ta.highest(high, inputs.callbackLength);
  const lowest = ta.lowest(low, inputs.callbackLength);

  const findExit = (index: number, side: Position['side'] | undefined): Decision['exit'] => {
    const isLeaving = inputs.isMiddleUsed
      ? crossedMiddle[index]
      : inputs.isSpotOnly && crossedDown[index];
    if (side === 'long' && isLeaving) {
      return { note: '🎃', side };
    }
    const top = highest[index];
    const bottom = lowest[index];
    if (!inputs.isCallbackUsed || !side || top === undefined || bottom === undefined) {
      return undefined;
    }
    const hasTurned =
      side === 'long'
        ? close[index] < top * (1 - callbackShare)
        : close[index] > bottom * (1 + callbackShare);
    return hasTurned ? { note: '❇️CALLBACK❇️', side } : undefined;
  };

  const decide = (index: number, position: Position | null): Decision => {
    const decision: Decision = { exit: findExit(index, position?.side) };
    if (crossedUp[index]) {
      decision.enter = { note: 'Long', side: 'long' };
    } else if (crossedDown[index] && !inputs.isSpotOnly) {
      decision.enter = { note: 'Short', side: 'short' };
    }
    if (!inputs.isProtected || !position) {
      return decision;
    }
    const isLong = position.side === 'long';
    const { stopLoss, takeProfitLong, takeProfitShort } = inputs;
    return {
      ...decision,
      ...protect(
        position,
        { stopLoss, takeProfit: isLong ? takeProfitLong : takeProfitShort },
        isLong
          ? { stopLoss: 'SL💚L', takeProfit: 'TP💚L' }
          : { stopLoss: 'SL❤️S', takeProfit: 'TP❤️S' },
      ),
    };
  };

  const trend = ta.ema(average('SMA', 1, inputs.barSource), 2);
  const paint = bars.map((_bar, index) => {
    const [quick, line, base] = [trend[index], fast[index], slow[index]];
    if (quick === undefined || line === undefined || base === undefined || quick === line) {
      return IN_WHITE;
    }
    if (line > base) {
      return quick > line ? IN_LIME : IN_YELLOW;
    }
    if (line < base) {
      return quick < line ? IN_RED : IN_BLUE;
    }
    return IN_WHITE;
  });
  const spread = (other: Column, below: number): Column =>
    fast.map((line, index) => ((line ?? 0) > (other[index] ?? 0) ? IN_LIME : below));

  const { isPainted, isSwingShown, swingLeft, swingRight } = inputs;
  const pivotHighs = findPivots(high, swingLeft, swingRight, 1);
  const pivotLows = findPivots(low, swingLeft, swingRight, -1);
  // A pivot is drawn a bar after it is confirmed, and once more where it was.
  const highs = carryForward(shift(pivotHighs, -1));
  const lows = carryForward(shift(pivotLows, -1));
  const early = swingRight + 1;
  const last = bars.length - 1;

  const rsi = ta.rsi(price, inputs.rsiLength);
  const { histogram } = ta.macd(close, inputs.macdFast, inputs.macdSlow, inputs.macdSignal);
  const surf = ta.ema(close, 21);
  const mark = (crossings: boolean[]): Column => keepWhere(close, (index) => crossings[index]);

  return {
    decide,
    draw: (backtest) => (inputs.isTableShown ? [drawTable(inputs, backtest)] : []),
    lines: {
      ...(inputs.isFastShown || isPainted ? { fast } : {}),
      ...(inputs.isMiddleUsed ? { middle } : {}),
      ...(inputs.isSlowShown || isPainted ? { slow } : {}),
      ...(isSwingShown
        ? { high: highs, highEarly: shift(highs, early), low: lows, lowEarly: shift(lows, early) }
        : {}),
      ...(isSwingShown && inputs.isStopShown
        ? { stop: keepWhere(carryForward(pivotLows), (index) => index === last) }
        : {}),
      ...(inputs.isTrailingShown ? { trailing: averageMonths(bars, config) } : {}),
      ...(inputs.isSurfShown
        ? {
            diveLong: ta.ema(close, 233),
            diveShort: ta.ema(close, 144),
            surf,
            surfClose: ta.sma(close, 34),
            surfHigh: ta.sma(high, 34),
            surfLow: ta.sma(low, 34),
          }
        : {}),
    },
    looks: {
      highEarlyTurn: shift(countTurns(highs), early),
      highTurn: countTurns(highs),
      lowEarlyTurn: shift(countTurns(lows), early),
      lowTurn: countTurns(lows),
      paint,
      ...(inputs.isFastShown ? {} : { fastTone: bars.map(() => UNSEEN) }),
      ...(inputs.isSlowShown ? {} : { slowTone: bars.map(() => UNSEEN) }),
      ...(isPainted ? { slowSpread: spread(slow, IN_BLUE) } : {}),
      ...(isPainted && inputs.isMiddleUsed ? { middleSpread: spread(middle, IN_RED) } : {}),
      ...(inputs.isRsiMarked
        ? {
            rsiDown: mark(ta.crossunder(rsi, inputs.rsiOversold)),
            rsiUp: mark(ta.crossover(rsi, inputs.rsiOverbought)),
          }
        : {}),
      ...(inputs.isMacdMarked
        ? { macdDown: mark(ta.crossunder(histogram, 0)), macdUp: mark(ta.crossover(histogram, 0)) }
        : {}),
      ...(inputs.isSurfMarked
        ? { surfDown: mark(ta.crossunder(close, surf)), surfUp: mark(ta.crossover(close, surf)) }
        : {}),
    },
    palette: PALETTE,
  };
};

export const X48_STRATEGY: StrategyDefinition<typeof INPUTS> = {
  bubbles: {
    Long: { color: GREEN, text: '🌙' },
    Short: { color: RED, text: '👻' },
  },
  defaultStyle: { colors: DRAWN.map(({ hex }) => hex) },
  fills: ['slow', 'middle'].map((other) => ({
    between: ['fast', other],
    color: 0,
    opacity: 0.3,
    paletteBy: `${other}Spread`,
    where: `${other}Spread`,
  })),
  id: 'x48-strategy',
  inputs: INPUTS,
  name: 'X48 策略（均線交叉＋停利停損＋波段）',
  plan,
  plots: DRAWN.map(({ hex: _hex, ...plot }, color) => ({ ...plot, color })),
  shortName: 'X48 策略',
};
