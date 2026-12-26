import { useState } from 'react';
import { fetch } from 'void/client';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '#components/ui/table';
import { ToggleGroup, ToggleGroupItem } from '#components/ui/toggle-group';
import { arrangeStatement, compareRevenues } from '../market/financial-figures.ts';
import type { TaiwanDividendRow } from '../market/taiwan-dividends.ts';
import type {
  RevenueMonth,
  StatementItem,
  StatementKind,
  ValuationDay,
} from '../market/taiwan-financials.ts';
import { unwrap } from '../rpc/envelope.ts';
import type { FundamentalKind, ReportAnswer } from '../rpc/report.ts';
import { formatNumber, formatSignedAmount, getTone } from './figures.ts';
import { FiguresTable } from './figures-table.tsx';
import type { TabProps } from './market-panel.tsx';
import { PanelMessage } from './panel-message.tsx';
import { RefetchButton } from './refetch-button.tsx';
import { SignedBars, SmallChart, ValueLine } from './small-charts.tsx';
import { useRequest } from './use-request.ts';

type ViewProps = Pick<TabProps, 'symbol' | 'theme'>;

const KINDS: { id: FundamentalKind; label: string }[] = [
  { id: 'valuation', label: '估值' },
  { id: 'revenue', label: '月營收' },
  { id: 'income', label: '損益表' },
  { id: 'balance', label: '資產負債表' },
  { id: 'cash-flow', label: '現金流量表' },
  { id: 'dividends', label: '股利' },
];

const VALUATION_DAYS = 1250;
const TABLE_DAYS = 120;
const REVENUE_MONTHS = 36;
const TABLE_MONTHS = 120;
const QUARTERS = 12;
const HUNDRED_MILLION = 100_000_000;
const MILLION = 1_000_000;

/** The only line that is not an amount of the whole company. */
const PER_SHARE = 'EPS';

const refetch = async (symbol: string, kind: FundamentalKind): Promise<void> => {
  unwrap(await fetch('/api/refetch-fundamentals', { body: { kind, symbol }, method: 'POST' }));
};

interface ReportViewProps<Row> {
  children: (rows: Row[]) => React.ReactNode;
  load: (signal: AbortSignal) => Promise<ReportAnswer<Row>>;
  symbol: string;
}

/** What a report says once it is in, or why it says nothing. */
function ReportView<Row>({ children, load, symbol }: ReportViewProps<Row>) {
  const { data, error, isLoading } = useRequest(symbol, load);

  if (isLoading) {
    return <PanelMessage title={`正在讀取 ${symbol} 的資料`} />;
  }
  if (error) {
    return (
      <PanelMessage title={error instanceof Error ? error.message : '資料讀取失敗'}>
        關掉面板再打開，會重新抓一次。
      </PanelMessage>
    );
  }
  if (!data?.rows.length) {
    return (
      <PanelMessage title={`${symbol} 沒有這項資料`}>
        估值、月營收和財報只有台股個股才有；股利還包含台股 ETF。
      </PanelMessage>
    );
  }
  return (
    <>
      {data.isLimited ? (
        <p className="text-xs text-muted-foreground">FinMind 已達額度上限，先顯示已存的資料</p>
      ) : null}
      {children(data.rows)}
    </>
  );
}

function ValuationView({ symbol, theme }: ViewProps) {
  return (
    <ReportView<ValuationDay>
      load={async (signal) =>
        unwrap(await fetch('/api/list-valuation-days', { query: { symbol }, signal }))
      }
      symbol={symbol}
    >
      {(days) => {
        const shown = days.slice(-VALUATION_DAYS);
        return (
          <div className="grid min-h-0 flex-1 grid-cols-2 gap-4">
            <div className="grid auto-rows-max gap-3 overflow-y-auto">
              <SmallChart title="本益比（倍）">
                <ValueLine
                  points={shown.flatMap(({ date, peRatio }) =>
                    peRatio === null ? [] : [{ date, value: peRatio }],
                  )}
                  theme={theme}
                />
              </SmallChart>
              <SmallChart title="股價淨值比（倍）">
                <ValueLine
                  points={shown.map(({ date, pbRatio }) => ({ date, value: pbRatio }))}
                  theme={theme}
                />
              </SmallChart>
              <SmallChart title="殖利率（%）">
                <ValueLine
                  points={shown.map(({ date, dividendYield }) => ({ date, value: dividendYield }))}
                  theme={theme}
                />
              </SmallChart>
            </div>
            <FiguresTable className="h-full">
              <TableHeader>
                <TableRow>
                  <TableHead>日期</TableHead>
                  <TableHead>本益比</TableHead>
                  <TableHead>股價淨值比</TableHead>
                  <TableHead>殖利率</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {days
                  .slice(-TABLE_DAYS)
                  .toReversed()
                  .map(({ date, dividendYield, pbRatio, peRatio }) => (
                    <TableRow key={date}>
                      <TableCell>{date.replaceAll('-', '/')}</TableCell>
                      <TableCell>{formatNumber(peRatio)}</TableCell>
                      <TableCell>{formatNumber(pbRatio)}</TableCell>
                      <TableCell>{formatNumber(dividendYield)}%</TableCell>
                    </TableRow>
                  ))}
              </TableBody>
            </FiguresTable>
          </div>
        );
      }}
    </ReportView>
  );
}

function RevenueView({ symbol, theme }: ViewProps) {
  return (
    <ReportView<RevenueMonth>
      load={async (signal) =>
        unwrap(await fetch('/api/list-revenue-months', { query: { symbol }, signal }))
      }
      symbol={symbol}
    >
      {(rows) => {
        const months = compareRevenues(rows);
        const shown = months.slice(-REVENUE_MONTHS);
        return (
          <div className="grid min-h-0 flex-1 grid-cols-2 gap-4">
            <div className="grid auto-rows-max gap-3 overflow-y-auto">
              <SmallChart title="月營收（億元）">
                <ValueLine
                  points={shown.map(({ month, revenue }) => ({
                    date: `${month}-01`,
                    value: revenue / HUNDRED_MILLION,
                  }))}
                  theme={theme}
                />
              </SmallChart>
              <SmallChart title="年增率（%）">
                <SignedBars
                  name="年增率"
                  points={shown.flatMap(({ month, yearGrowth }) =>
                    yearGrowth === null ? [] : [{ date: month.slice(0, 7), value: yearGrowth }],
                  )}
                  theme={theme}
                />
              </SmallChart>
            </div>
            <FiguresTable className="h-full">
              <TableHeader>
                <TableRow>
                  <TableHead>月份</TableHead>
                  <TableHead>營收（億元）</TableHead>
                  <TableHead>月增 %</TableHead>
                  <TableHead>年增 %</TableHead>
                  <TableHead>累計營收（億元）</TableHead>
                  <TableHead>累計年增 %</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {months
                  .slice(-TABLE_MONTHS)
                  .toReversed()
                  .map(
                    ({ cumulative, cumulativeGrowth, month, monthGrowth, revenue, yearGrowth }) => (
                      <TableRow key={month}>
                        <TableCell>{month.replace('-', '/')}</TableCell>
                        <TableCell>{formatNumber(revenue / HUNDRED_MILLION)}</TableCell>
                        <TableCell className={getTone(monthGrowth)}>
                          {formatSignedAmount(monthGrowth)}
                        </TableCell>
                        <TableCell className={getTone(yearGrowth)}>
                          {formatSignedAmount(yearGrowth)}
                        </TableCell>
                        <TableCell>
                          {formatNumber(cumulative === null ? null : cumulative / HUNDRED_MILLION)}
                        </TableCell>
                        <TableCell className={getTone(cumulativeGrowth)}>
                          {formatSignedAmount(cumulativeGrowth)}
                        </TableCell>
                      </TableRow>
                    ),
                  )}
              </TableBody>
            </FiguresTable>
          </div>
        );
      }}
    </ReportView>
  );
}

const PERIOD_NOTES: Record<StatementKind, string> = {
  balance: '季底餘額',
  'cash-flow': '當年第一季起累計',
  income: '單季',
};

const describeQuarter = (date: string): string =>
  `${date.slice(0, 4)} Q${Math.ceil(Number(date.slice(5, 7)) / 3)}`;

const formatItem = (id: string, value: number | undefined): string =>
  formatNumber(value === undefined || id === PER_SHARE ? value : Math.round(value / MILLION));

function StatementView({ kind, symbol }: { kind: StatementKind; symbol: string }) {
  return (
    <ReportView<StatementItem>
      load={async (signal) =>
        unwrap(await fetch('/api/list-statement-items', { query: { kind, symbol }, signal }))
      }
      symbol={symbol}
    >
      {(rows) => {
        const { items, quarters } = arrangeStatement(rows, { count: QUARTERS, kind });
        return (
          <FiguresTable className="min-h-0 flex-1">
            <TableHeader>
              <TableRow>
                <TableHead>百萬元，{PERIOD_NOTES[kind]}</TableHead>
                {quarters.map((quarter) => (
                  <TableHead key={quarter}>{describeQuarter(quarter)}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map(({ id, name, values }) => (
                <TableRow key={id}>
                  <TableCell>{id === PER_SHARE ? `${name}（元）` : name}</TableCell>
                  {quarters.map((quarter) => (
                    <TableCell key={quarter}>{formatItem(id, values[quarter])}</TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </FiguresTable>
        );
      }}
    </ReportView>
  );
}

const formatDate = (date: string): string => date.replaceAll('-', '/') || '—';

function DividendsView({ symbol }: { symbol: string }) {
  return (
    <ReportView<TaiwanDividendRow>
      load={async (signal) =>
        unwrap(await fetch('/api/list-dividends', { query: { symbol }, signal }))
      }
      symbol={symbol}
    >
      {(rows) => (
        <FiguresTable className="min-h-0 flex-1">
          <TableHeader>
            <TableRow>
              <TableHead>所屬期間</TableHead>
              <TableHead>現金股利（元）</TableHead>
              <TableHead>股票股利（元）</TableHead>
              <TableHead>公告日</TableHead>
              <TableHead>除息日</TableHead>
              <TableHead>除權日</TableHead>
              <TableHead>現金發放日</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.toReversed().map((row) => (
              <TableRow
                key={`${row.year}|${row.AnnouncementDate}|${row.CashExDividendTradingDate}|${row.StockExDividendTradingDate}`}
              >
                <TableCell>{row.year}</TableCell>
                <TableCell>
                  {formatNumber(row.CashEarningsDistribution + row.CashStatutorySurplus)}
                </TableCell>
                <TableCell>
                  {formatNumber(row.StockEarningsDistribution + row.StockStatutorySurplus)}
                </TableCell>
                <TableCell>{formatDate(row.AnnouncementDate)}</TableCell>
                <TableCell>{formatDate(row.CashExDividendTradingDate)}</TableCell>
                <TableCell>{formatDate(row.StockExDividendTradingDate)}</TableCell>
                <TableCell>{formatDate(row.CashDividendPaymentDate)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </FiguresTable>
      )}
    </ReportView>
  );
}

const renderView = (kind: FundamentalKind, props: ViewProps): React.ReactNode => {
  switch (kind) {
    case 'dividends':
      return <DividendsView symbol={props.symbol} />;
    case 'revenue':
      return <RevenueView {...props} />;
    case 'valuation':
      return <ValuationView {...props} />;
    default:
      return <StatementView kind={kind} symbol={props.symbol} />;
  }
};

/** What the Taiwan company on the chart reports on itself. Only the report shown is asked for. */
export function FundamentalsPanel({ symbol, theme }: TabProps) {
  const [kind, setKind] = useState<FundamentalKind>('valuation');
  const [version, setVersion] = useState(0);

  return (
    <div className="flex h-full flex-col gap-2 px-3 pt-2">
      <div className="flex items-center gap-2">
        <ToggleGroup
          aria-label="基本面"
          onValueChange={([id]) => {
            const picked = KINDS.find((item) => item.id === id);
            if (picked) {
              setKind(picked.id);
            }
          }}
          size="sm"
          spacing={1}
          value={[kind]}
        >
          {KINDS.map(({ id, label }) => (
            <ToggleGroupItem key={id} value={id}>
              {label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <RefetchButton
          onDone={() => setVersion((current) => current + 1)}
          refetch={() => refetch(symbol, kind)}
        />
      </div>
      <div className="contents" key={`${kind}|${version}`}>
        {renderView(kind, { symbol, theme })}
      </div>
    </div>
  );
}
