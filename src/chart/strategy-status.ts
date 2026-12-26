/*
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of
 * the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * The table and the look of the orders are ported to TypeScript from the Pine Script
 * "X48_LibaryStrategyStatus" and the chart published with it, © X4815162342:
 * https://tw.tradingview.com/script/Vg4LmYYm-X48-LibaryStrategyStatus/
 */
import type { DefinedIndicatorInput, IndicatorTableDrawing, InputsOf } from '@tradecanvas/chart';
import { summarizeTrades } from '../market/backtest-report.ts';
import type { StrategyResult } from './backtest-store.ts';
import { fade, isDark, makeReadable } from './snr-colors.ts';
import type { StrategyDefinition } from './strategy-indicator.ts';

/** Pine's own colours. */
const BLACK = '#363a45';
const BLUE = '#2962ff';
const GREEN = '#4caf50';
const RED = '#ff5252';
const WHITE = '#ffffff';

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

const STATUS_INPUTS = {
  isBuyShown: { default: true, label: '顯示買進箭頭' },
  isSellShown: { default: true, label: '顯示賣出箭頭' },
  isTableShown: { default: true, label: '顯示績效表' },
  isNetProfitShown: { default: true, label: '績效表欄位：淨利（Netprofit）' },
  isCountShown: { default: true, label: '績效表欄位：平倉筆數（CloseTrade）' },
  isWinRateShown: { default: true, label: '績效表欄位：勝率（Win）' },
  isFactorShown: { default: true, label: '績效表欄位：獲利因子（Factor）' },
  isDrawdownShown: { default: true, label: '績效表欄位：最大回撤（Drawdown）' },
  tablePosition: { default: '中下', label: '績效表位置', options: Object.keys(TABLE_POSITIONS) },
  tableSize: { default: '自動', label: '績效表字級', options: Object.keys(TABLE_SIZES) },
  tableColor: { default: BLUE, kind: 'color', label: '績效表標題底色' },
} satisfies Record<string, DefinedIndicatorInput>;

type StatusInputs = typeof STATUS_INPUTS;

/** A strategy that has been through `showStatus`. */
export type ShownStrategy = StrategyDefinition<StatusInputs>;

const drawTable = (
  settings: InputsOf<StatusInputs>,
  { backtest: { maxDrawdown, trades }, capital }: StrategyResult,
  ground: string,
): IndicatorTableDrawing[] => {
  const { count, losses, netProfit, profitFactor, wins, winRate } = summarizeTrades(trades);
  const write = (value: number, digits = 2): string =>
    value.toLocaleString('en-US', { maximumFractionDigits: digits });
  // The script's own colours are for a dark chart.
  const isGroundDark = isDark(ground);
  const [ink, paper] = isGroundDark ? [WHITE, BLACK] : [BLACK, WHITE];
  const red = isGroundDark ? RED : makeReadable(RED, { fill: paper, ground, transparency: 30 });
  const tone = netProfit < 0 ? red : ink;
  const columns = [
    {
      isShown: settings.isNetProfitShown,
      text: `${write(netProfit)}\n${capital > 0 ? `${write((netProfit / capital) * 100)} %` : '—'}`,
      title: 'Netprofit',
      tone,
    },
    {
      isShown: settings.isCountShown,
      text: `${write(count)}\nW: ${wins} | L: ${losses}`,
      title: 'CloseTrade',
      tone: ink,
    },
    {
      isShown: settings.isWinRateShown,
      text: winRate === null ? '—' : `${write(winRate)} %`,
      title: 'Win',
      tone: ink,
    },
    {
      isShown: settings.isFactorShown,
      text: profitFactor === null ? '—' : write(profitFactor, 3),
      title: 'Factor',
      tone,
    },
    { isShown: settings.isDrawdownShown, text: write(maxDrawdown), title: 'Drawdown', tone: red },
  ].filter(({ isShown }) => isShown);
  if (!settings.isTableShown || columns.length === 0) {
    return [];
  }
  const size = TABLE_SIZES[settings.tableSize];
  return [
    {
      borderColor: BLACK,
      cells: columns.flatMap(({ text, title, tone: textColor }, column) => [
        {
          color: fade(settings.tableColor, 80),
          column,
          row: 0,
          size,
          text: title,
          textColor: ink,
        },
        { color: fade(paper, 30), column, row: 1, size, text, textColor },
      ]),
      columns: columns.length,
      kind: 'table',
      position: TABLE_POSITIONS[settings.tablePosition],
      rows: 2,
    },
  ];
};

/**
 * Shows what a strategy does on the chart: an arrow at each of its orders and a table of what they
 * came to, both under settings of their own. The strategy itself is only its rules and its lines.
 */
export const showStatus = <Own extends Record<string, DefinedIndicatorInput>>(
  strategy: StrategyDefinition<Own>,
): ShownStrategy => ({
  ...strategy,
  inputs: { ...strategy.inputs, ...STATUS_INPUTS },
  plan(bars, settings, config, shown) {
    const plan = strategy.plan(bars, settings as unknown as InputsOf<Own>, config, shown);
    return (
      plan && {
        ...plan,
        draw: (result) => [
          ...(plan.draw?.(result) ?? []),
          ...drawTable(settings, result, config.chartColors?.background ?? BLACK),
        ],
        mark: (orders) =>
          orders
            .filter(({ isBuy }) => (isBuy ? settings.isBuyShown : settings.isSellShown))
            .map((order) => {
              const sign = order.isBuy ? { color: GREEN, text: '🌙' } : { color: RED, text: '👻' };
              const { high, low } = bars[order.bar];
              return { ...order, bubble: order.isEntry ? sign : undefined, high, low };
            }),
      }
    );
  },
});
