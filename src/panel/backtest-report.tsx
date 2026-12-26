import { PerformanceDashboard, type Theme } from '@tradecanvas/chart';
import { useState } from 'react';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '#components/ui/table';
import type { StrategyResult } from '../chart/backtest-store.ts';
import { summarizeAccount, summarizeTrades, type TradeSummary } from '../market/backtest-report.ts';
import { formatAmount, formatNumber, formatSignedAmount, getTone } from './figures.ts';
import { FiguresTable } from './figures-table.tsx';
import { FinanceChart } from './finance-chart.tsx';

interface BacktestReportProps {
  result: StrategyResult;
  theme: Theme;
}

interface Figure {
  format?: (value: number | null) => string;
  hasTone?: boolean;
  key: keyof TradeSummary;
  label: string;
}

const LABELS = {
  cagr: '年化報酬（已平倉）',
  drawdown: '回撤',
  equityCurve: '權益曲線',
  maxDrawdown: '最大回撤',
  monthlyReturns: '每月報酬（%）',
  profitFactor: '獲利因子',
  sharpe: '夏普值',
  sortino: '索提諾值',
  totalReturn: '總報酬（已平倉）',
  trades: '交易筆數',
  winRate: '勝率',
};

const formatPercent = (value: number | null): string =>
  value === null ? '—' : `${formatAmount(value)}%`;

const FIGURES: Figure[] = [
  { format: formatSignedAmount, hasTone: true, key: 'netProfit', label: '淨利（已平倉）' },
  { format: formatAmount, key: 'grossProfit', label: '毛利' },
  { format: formatAmount, key: 'grossLoss', label: '毛損' },
  { format: formatAmount, key: 'profitFactor', label: '獲利因子' },
  { format: formatAmount, key: 'costs', label: '手續費與稅' },
  { key: 'count', label: '已平倉筆數' },
  { key: 'wins', label: '獲利筆數' },
  { key: 'losses', label: '虧損筆數' },
  { format: formatPercent, key: 'winRate', label: '勝率' },
  { format: formatSignedAmount, hasTone: true, key: 'averageProfit', label: '平均每筆損益' },
  { format: formatSignedAmount, hasTone: true, key: 'averageWin', label: '平均獲利' },
  { format: formatSignedAmount, hasTone: true, key: 'averageLoss', label: '平均虧損' },
  { format: formatSignedAmount, hasTone: true, key: 'largestWin', label: '最大單筆獲利' },
  { format: formatSignedAmount, hasTone: true, key: 'largestLoss', label: '最大單筆虧損' },
  { key: 'averageBars', label: '平均持有 K 線數' },
];

/** The same for as long as only the forming bar has changed. */
const getSignature = ({ backtest, bars, capital, symbol, timeframe }: StrategyResult): string =>
  [
    symbol,
    timeframe,
    bars,
    capital,
    backtest.orders.length,
    backtest.equity.at(-2)?.equity,
    backtest.maxDrawdown,
  ].join('|');

function Dashboard({ result, theme }: BacktestReportProps) {
  return (
    <FinanceChart
      create={(container) => {
        const { backtest, capital, firstOpen, lastClose } = result;
        const { count, profitFactor, winRate, wins } = summarizeTrades(backtest.trades);
        const { annualReturn, sharpe, sortino, totalReturn } = summarizeAccount(backtest, {
          capital,
          firstOpen,
          lastClose,
        });
        return new PerformanceDashboard(container, {
          labels: LABELS,
          locale: 'zh-TW',
          result: {
            equityCurve: backtest.equity,
            metrics: {
              cagr: (annualReturn ?? 0) / 100,
              maxDrawdownPct: backtest.maxDrawdownPercent / 100,
              profitFactor: profitFactor ?? (wins > 0 ? Infinity : 0),
              sharpe: sharpe ?? 0,
              sortino: sortino ?? 0,
              totalReturnPct: (totalReturn ?? 0) / 100,
              trades: count,
              winRate: (winRate ?? 0) / 100,
            },
          },
          theme,
        });
      }}
    />
  );
}

function SummaryTable({
  result: { backtest, capital, currency, firstOpen, lastClose },
}: {
  result: StrategyResult;
}) {
  const { marginCalls = 0, maxDrawdown, maxDrawdownPercent, skippedEntries = 0, trades } = backtest;
  const { buyAndHold, openProfit } = summarizeAccount(backtest, { capital, firstOpen, lastClose });
  const summaries = [
    summarizeTrades(trades),
    summarizeTrades(trades.filter(({ side }) => side === 'long')),
    summarizeTrades(trades.filter(({ side }) => side === 'short')),
  ];
  return (
    <FiguresTable className="h-full">
      <TableHeader>
        <TableRow>
          <TableHead>{currency}</TableHead>
          <TableHead>全部</TableHead>
          <TableHead>做多</TableHead>
          <TableHead>做空</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableCell>初始資金</TableCell>
          <TableCell>{formatNumber(capital)}</TableCell>
          <TableCell />
          <TableCell />
        </TableRow>
        {FIGURES.map(({ format = formatNumber, hasTone, key, label }) => (
          <TableRow key={key}>
            <TableCell>{label}</TableCell>
            {summaries.map((summary, index) => (
              <TableCell className={hasTone ? getTone(summary[key]) : undefined} key={index}>
                {format(summary[key])}
              </TableCell>
            ))}
          </TableRow>
        ))}
        <TableRow>
          <TableCell>未平倉損益</TableCell>
          <TableCell className={getTone(openProfit)}>{formatSignedAmount(openProfit)}</TableCell>
          <TableCell />
          <TableCell />
        </TableRow>
        <TableRow>
          <TableCell>最大回撤</TableCell>
          <TableCell>
            {formatAmount(maxDrawdown)}（{formatPercent(maxDrawdownPercent)}）
          </TableCell>
          <TableCell />
          <TableCell />
        </TableRow>
        {marginCalls > 0 && (
          <TableRow>
            <TableCell>保證金追繳強平次數</TableCell>
            <TableCell>{formatNumber(marginCalls)}</TableCell>
            <TableCell />
            <TableCell />
          </TableRow>
        )}
        {skippedEntries > 0 && (
          <TableRow>
            <TableCell>略過進場次數（取整／保證金不足）</TableCell>
            <TableCell>{formatNumber(skippedEntries)}</TableCell>
            <TableCell />
            <TableCell />
          </TableRow>
        )}
        <TableRow>
          <TableCell>買進持有（整段區間）</TableCell>
          <TableCell className={getTone(buyAndHold)}>{formatPercent(buyAndHold)}</TableCell>
          <TableCell />
          <TableCell />
        </TableRow>
      </TableBody>
    </FiguresTable>
  );
}

/** How a strategy did: its account over time, and its trades by side. */
export function BacktestReport({ result, theme }: BacktestReportProps) {
  // The charts are drawn anew with each result, so they wait for one that changes the past.
  const [drawn, setDrawn] = useState(result);
  if (getSignature(drawn) !== getSignature(result)) {
    setDrawn(result);
  }

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(26rem,auto)] gap-3">
      <div className="overflow-y-auto">
        <Dashboard result={drawn} theme={theme} />
      </div>
      <SummaryTable result={result} />
    </div>
  );
}
