import { useState } from 'react';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '#components/ui/table';
import type { StrategyResult } from '../chart/backtest-store.ts';
import { formatQuantity } from '../chart/order-marks.ts';
import type { Trade } from '../market/backtest.ts';
import { formatAmount, formatSignedAmount, getTone } from './figures.ts';
import { FiguresTable } from './figures-table.tsx';
import { PanelMessage } from './panel-message.tsx';

interface TradesTableProps {
  onTimeOpen: (time: number) => void;
  result: StrategyResult;
}

/** More come as the table is scrolled to its end. */
const ROWS_AT_ONCE = 100;

/** Prices run from small fractions to tens of thousands. */
const price = new Intl.NumberFormat('zh-TW', { maximumSignificantDigits: 8 });

/** The running total is of the closed trades, as the net profit is. */
const listRows = (trades: Trade[]): { number: number; total: number; trade: Trade }[] => {
  let total = 0;
  return trades
    .map((trade, index) => {
      total += trade.exit ? trade.profit : 0;
      return { number: index + 1, total, trade };
    })
    .toReversed();
};

/** A strategy's trades, the newest first. A row takes the chart to its entry. */
export function TradesTable({ onTimeOpen, result }: TradesTableProps) {
  const [limit, setLimit] = useState(ROWS_AT_ONCE);
  const { backtest, currency, timeframe, timeZone } = result;
  const { trades } = backtest;
  const format = new Intl.DateTimeFormat('zh-TW', {
    dateStyle: 'short',
    hourCycle: 'h23',
    timeStyle: /[mh]$/.test(timeframe) ? 'short' : undefined,
    timeZone,
  });

  if (trades.length === 0) {
    return (
      <PanelMessage title="沒有任何一筆交易">
        這段期間沒有出現進場訊號，可以改策略設定或回測區間。
      </PanelMessage>
    );
  }

  const rows = listRows(trades);
  return (
    <FiguresTable
      className="min-h-0 flex-1"
      onEndReach={() => setLimit((current) => Math.min(current, rows.length) + ROWS_AT_ONCE)}
    >
      <TableHeader>
        <TableRow>
          <TableHead>#</TableHead>
          <TableHead>方向</TableHead>
          <TableHead>進場時間</TableHead>
          <TableHead>訊號</TableHead>
          <TableHead>進場價</TableHead>
          <TableHead>出場時間</TableHead>
          <TableHead>訊號</TableHead>
          <TableHead>出場價</TableHead>
          <TableHead>數量</TableHead>
          <TableHead>損益（{currency}）</TableHead>
          <TableHead>損益 %</TableHead>
          <TableHead>累計損益（已平倉）</TableHead>
          <TableHead>途中最大獲利</TableHead>
          <TableHead>途中最大虧損</TableHead>
          <TableHead>手續費與稅</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.slice(0, limit).map(({ number, total: sum, trade }) => {
          const { costs, drawdown, entry, exit, profit, profitPercent, quantity, runUp, side } =
            trade;
          return (
            <TableRow
              className="cursor-pointer"
              key={number}
              onClick={() => onTimeOpen(entry.time)}
            >
              <TableCell>{number}</TableCell>
              <TableCell>{side === 'long' ? '做多' : '做空'}</TableCell>
              <TableCell>{format.format(entry.time)}</TableCell>
              <TableCell>{entry.note}</TableCell>
              <TableCell>{price.format(entry.price)}</TableCell>
              <TableCell>{exit ? format.format(exit.time) : '未平倉'}</TableCell>
              <TableCell>{exit?.note}</TableCell>
              <TableCell>{exit ? price.format(exit.price) : null}</TableCell>
              <TableCell>{formatQuantity(quantity)}</TableCell>
              <TableCell className={getTone(profit)}>{formatSignedAmount(profit)}</TableCell>
              <TableCell className={getTone(profit)}>{formatSignedAmount(profitPercent)}</TableCell>
              <TableCell className={getTone(sum)}>{formatSignedAmount(sum)}</TableCell>
              <TableCell>{formatAmount(runUp)}</TableCell>
              <TableCell>{formatAmount(drawdown)}</TableCell>
              <TableCell>{formatAmount(costs)}</TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </FiguresTable>
  );
}
