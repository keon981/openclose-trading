import { BarChart, EquityCurveChart, type Theme } from '@tradecanvas/chart';
import { PlusIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '#components/ui/button';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '#components/ui/table';
import { fetchChipDays } from '../chart/chip-indicators.ts';
import { FALL_COLOR, RISE_COLOR } from '../chart/theme.ts';
import type { ChipDay } from '../market/chips.ts';
import { formatNumber, formatSigned, getTone } from './figures.ts';
import { FiguresTable } from './figures-table.tsx';
import { FinanceChart } from './finance-chart.tsx';
import type { TabProps } from './market-panel.tsx';
import { PanelMessage } from './panel-message.tsx';
import { useRequest } from './use-request.ts';

type Investor = 'dealer' | 'foreign' | 'total' | 'trust';

const INVESTORS: { id: Investor; name: string }[] = [
  { id: 'foreign', name: '外資' },
  { id: 'trust', name: '投信' },
  { id: 'dealer', name: '自營商' },
  { id: 'total', name: '三大法人' },
];
const PERIODS = [1, 5, 20, 60];
const CHART_DAYS = 60;
const TABLE_DAYS = 120;

const getNet = (day: ChipDay, investor: Investor): number => {
  const { dealer, foreign, trust } = day;
  return investor === 'total'
    ? (dealer ?? 0) + (foreign ?? 0) + (trust ?? 0)
    : (day[investor] ?? 0);
};

/** How many days in a row it has bought, or sold as a negative number, up to the last. */
const countStreak = (nets: number[]): number => {
  const sign = Math.sign(nets.at(-1) ?? 0);
  const start = nets.findLastIndex((net) => Math.sign(net) !== sign);
  return sign * (nets.length - 1 - start);
};

const describeStreak = (streak: number): string => {
  if (streak === 0) {
    return '—';
  }
  return streak > 0 ? `連買 ${streak} 日` : `連賣 ${-streak} 日`;
};

function SmallChart({ children, title }: { children: ReactNode; title: string }) {
  return (
    <figure className="flex h-36 flex-col gap-1">
      <figcaption className="text-xs text-muted-foreground">{title}</figcaption>
      <div className="min-h-0 flex-1">{children}</div>
    </figure>
  );
}

function FlowChart({
  days,
  investor,
  theme,
}: {
  days: ChipDay[];
  investor: Investor;
  theme: Theme;
}) {
  return (
    <FinanceChart
      create={(container) =>
        new BarChart(container, {
          categories: days.map(({ date }) => date.slice(5).replace('-', '/')),
          colorBySign: { negative: FALL_COLOR, positive: RISE_COLOR },
          legend: false,
          locale: 'zh-TW',
          series: [{ name: '買賣超', values: days.map((day) => getNet(day, investor)) }],
          theme,
          valueFormat: formatSigned,
        })
      }
    />
  );
}

function BalanceChart({
  days,
  item,
  theme,
}: {
  days: ChipDay[];
  item: 'margin' | 'short';
  theme: Theme;
}) {
  return (
    <FinanceChart
      create={(container) =>
        new EquityCurveChart(container, {
          data: days.flatMap((day) => {
            const value = day[item];
            return value === null ? [] : [{ time: Date.parse(day.date), value }];
          }),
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

function SummaryTable({ days }: { days: ChipDay[] }) {
  return (
    <FiguresTable>
      <TableHeader>
        <TableRow>
          <TableHead>買賣超（張）</TableHead>
          {PERIODS.map((period) => (
            <TableHead key={period}>{period === 1 ? '最新' : `${period} 日`}</TableHead>
          ))}
          <TableHead>連續</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {INVESTORS.map(({ id, name }) => {
          const nets = days.map((day) => getNet(day, id));
          const streak = countStreak(nets);
          return (
            <TableRow key={id}>
              <TableCell>{name}</TableCell>
              {PERIODS.map((period) => {
                const net = nets.slice(-period).reduce((sum, value) => sum + value, 0);
                return (
                  <TableCell className={getTone(net)} key={period}>
                    {formatSigned(net)}
                  </TableCell>
                );
              })}
              <TableCell className={getTone(streak)}>{describeStreak(streak)}</TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </FiguresTable>
  );
}

function DaysTable({ days }: { days: ChipDay[] }) {
  const rows = days
    .map((day, index) => ({ before: days[index - 1] as ChipDay | undefined, day }))
    .slice(-TABLE_DAYS)
    .toReversed();
  const getChange = (now: number | null, before: number | null | undefined): number | null =>
    now === null || before === null || before === undefined ? null : now - before;

  return (
    <FiguresTable className="h-full">
      <TableHeader>
        <TableRow>
          <TableHead>日期</TableHead>
          {INVESTORS.map(({ id, name }) => (
            <TableHead key={id}>{name}</TableHead>
          ))}
          <TableHead>融資餘額</TableHead>
          <TableHead>增減</TableHead>
          <TableHead>融券餘額</TableHead>
          <TableHead>增減</TableHead>
          <TableHead>券資比</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(({ before, day }) => {
          const { date, margin, short } = day;
          const marginChange = getChange(margin, before?.margin);
          const shortChange = getChange(short, before?.short);
          return (
            <TableRow key={date}>
              <TableCell>{date.replaceAll('-', '/')}</TableCell>
              {INVESTORS.map(({ id }) => {
                const net = day.foreign === null ? null : getNet(day, id);
                return (
                  <TableCell className={getTone(net)} key={id}>
                    {formatSigned(net)}
                  </TableCell>
                );
              })}
              <TableCell>{formatNumber(margin)}</TableCell>
              <TableCell className={getTone(marginChange)}>{formatSigned(marginChange)}</TableCell>
              <TableCell>{formatNumber(short)}</TableCell>
              <TableCell className={getTone(shortChange)}>{formatSigned(shortChange)}</TableCell>
              <TableCell>
                {margin && short !== null ? `${((short / margin) * 100).toFixed(1)}%` : '—'}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </FiguresTable>
  );
}

/** What the institutions and the margin traders did with the Taiwan stock on the chart. */
export function ChipsPanel({ onIndicatorAdd, symbol, theme }: TabProps) {
  const {
    data: days,
    error,
    isLoading,
  } = useRequest(symbol, (signal) => fetchChipDays(symbol, signal));

  if (isLoading) {
    return null;
  }
  if (error) {
    return <PanelMessage title="籌碼資料讀取失敗">重新整理頁面再試一次。</PanelMessage>;
  }
  if (!days?.length) {
    return (
      <PanelMessage title={`${symbol} 沒有籌碼資料`}>
        法人買賣超與融資融券只有台股的個股與 ETF 才有。
      </PanelMessage>
    );
  }

  const shown = days.slice(-CHART_DAYS);
  return (
    <div className="grid h-full grid-cols-2 gap-4 px-3 pt-2">
      <div className="grid auto-rows-max gap-3 overflow-y-auto pb-2">
        <div className="flex items-center gap-2">
          <Button onClick={() => onIndicatorAdd('institution-flow')} size="xs" variant="outline">
            <PlusIcon data-icon="inline-start" />
            法人買賣超副圖
          </Button>
          <Button onClick={() => onIndicatorAdd('margin-balance')} size="xs" variant="outline">
            <PlusIcon data-icon="inline-start" />
            融資融券副圖
          </Button>
        </div>
        <SummaryTable days={days} />
        <div className="grid grid-cols-2 gap-3">
          {INVESTORS.map(({ id, name }) => (
            <SmallChart key={id} title={`${name}買賣超（張）`}>
              <FlowChart days={shown} investor={id} theme={theme} />
            </SmallChart>
          ))}
          <SmallChart title="融資餘額（張）">
            <BalanceChart days={shown} item="margin" theme={theme} />
          </SmallChart>
          <SmallChart title="融券餘額（張）">
            <BalanceChart days={shown} item="short" theme={theme} />
          </SmallChart>
        </div>
      </div>
      <DaysTable days={days} />
    </div>
  );
}
