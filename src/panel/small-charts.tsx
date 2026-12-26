import { BarChart, EquityCurveChart, type Theme } from '@tradecanvas/chart';
import type { ReactNode } from 'react';
import { FALL_COLOR, RISE_COLOR } from '../chart/theme.ts';
import { formatBarDate, formatNumber, formatSigned } from './figures.ts';
import { FinanceChart } from './finance-chart.tsx';

export interface DatedValue {
  /** As `2026-12-24`, or `2026-12` for a month. */
  date: string;
  value: number;
}

interface SeriesProps {
  points: DatedValue[];
  theme: Theme;
}

export function SmallChart({ children, title }: { children: ReactNode; title: string }) {
  return (
    <figure className="flex h-36 flex-col gap-1">
      <figcaption className="text-xs text-muted-foreground">{title}</figcaption>
      <div className="min-h-0 flex-1">{children}</div>
    </figure>
  );
}

/** Bars above and below zero, one a day or a month. */
export function SignedBars({ name, points, theme }: SeriesProps & { name: string }) {
  return (
    <FinanceChart
      create={(container) =>
        new BarChart(container, {
          categories: points.map(({ date }) => formatBarDate(date)),
          colorBySign: { negative: FALL_COLOR, positive: RISE_COLOR },
          legend: false,
          locale: 'zh-TW',
          series: [{ name, values: points.map(({ value }) => value) }],
          theme,
          valueFormat: formatSigned,
        })
      }
    />
  );
}

export function ValueLine({ points, theme }: SeriesProps) {
  return (
    <FinanceChart
      create={(container) =>
        new EquityCurveChart(container, {
          data: points.map(({ date, value }) => ({ time: Date.parse(date), value })),
          drawdown: false,
          fillArea: false,
          lineColor: theme.lineColor,
          locale: 'zh-TW',
          theme,
          valueFormat: formatNumber,
        })
      }
    />
  );
}
