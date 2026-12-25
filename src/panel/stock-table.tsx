import { ArrowDownIcon, ArrowUpIcon, CheckIcon, PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '#components/ui/button';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '#components/ui/table';
import {
  getMetric,
  isCount,
  type MetricId,
  type ScreenOrder,
  type ScreenRow,
} from '../market/screening.ts';
import { getTone } from './figures.ts';
import { FiguresTable } from './figures-table.tsx';

interface StockTableProps {
  listed: string[];
  metrics: MetricId[];
  onOrderChange: (order: ScreenOrder) => void;
  onSymbolOpen: (symbol: string) => void;
  onWatchlistAdd: (symbol: string) => void;
  order: ScreenOrder;
  rows: ScreenRow[];
  /** The symbol on the chart. */
  symbol: string;
}

/** More come as the table is scrolled to its end. */
const ROWS_AT_ONCE = 100;

const createFormat = (digits: number, signDisplay: 'auto' | 'exceptZero'): Intl.NumberFormat =>
  new Intl.NumberFormat('zh-TW', {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
    signDisplay,
  });

const COUNT = { plain: createFormat(0, 'auto'), signed: createFormat(0, 'exceptZero') };
const DECIMAL = { plain: createFormat(2, 'auto'), signed: createFormat(2, 'exceptZero') };

const formatMetric = (id: MetricId, value: number | null): string => {
  const metric = getMetric(id);
  if (value === null) {
    return '—';
  }
  if (metric.choices) {
    return metric.choices.find((choice) => choice.value === value)?.label ?? '—';
  }
  return (isCount(metric) ? COUNT : DECIMAL)[metric.isSigned ? 'signed' : 'plain'].format(value);
};

/** The stocks picked, a row each. Its headers order them and its rows open them on the chart. */
export function StockTable({
  listed,
  metrics,
  onOrderChange,
  onSymbolOpen,
  onWatchlistAdd,
  order,
  rows,
  symbol,
}: StockTableProps) {
  const [limit, setLimit] = useState(ROWS_AT_ONCE);
  const listedSymbols = new Set(listed);

  return (
    <FiguresTable
      className="min-h-0 flex-1"
      onEndReach={() => setLimit((current) => Math.min(current, rows.length) + ROWS_AT_ONCE)}
    >
      <TableHeader>
        <TableRow>
          <TableHead className="sticky left-0 bg-background">股票</TableHead>
          {metrics.map((id) => {
            const { label, unit } = getMetric(id);
            const isActive = order.metric === id;
            const isDescending = !isActive || !order.isDescending;
            return (
              <TableHead
                aria-sort={isActive ? (order.isDescending ? 'descending' : 'ascending') : undefined}
                key={id}
              >
                <Button
                  className="-mr-2"
                  onClick={() => onOrderChange({ isDescending, metric: id })}
                  size="xs"
                  variant="ghost"
                >
                  {label}
                  {unit ? <span className="text-muted-foreground">{unit}</span> : null}
                  {isActive ? order.isDescending ? <ArrowDownIcon /> : <ArrowUpIcon /> : null}
                </Button>
              </TableHead>
            );
          })}
          <TableHead>產業</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.slice(0, limit).map((row) => {
          const isListed = listedSymbols.has(row.symbol);
          return (
            <TableRow
              className="group/stock cursor-pointer bg-background hover:bg-muted"
              data-state={row.symbol === symbol ? 'selected' : undefined}
              key={row.symbol}
              onClick={() => onSymbolOpen(row.symbol)}
            >
              <TableCell className="sticky left-0 bg-inherit">
                <div className="flex items-center justify-between gap-2">
                  <Button className="px-0" size="xs" variant="link">
                    {row.symbol}
                    <span className="max-w-36 truncate font-normal">{row.name}</span>
                  </Button>
                  <Button
                    aria-label={isListed ? `${row.name}已在自選股` : `把${row.name}加入自選股`}
                    className="opacity-0 group-hover/stock:opacity-100 focus-visible:opacity-100"
                    disabled={isListed}
                    onClick={(event) => {
                      event.stopPropagation();
                      onWatchlistAdd(row.symbol);
                    }}
                    size="icon-xs"
                    variant="ghost"
                  >
                    {isListed ? <CheckIcon /> : <PlusIcon />}
                  </Button>
                </div>
              </TableCell>
              {metrics.map((id) => {
                const { choices, isSigned } = getMetric(id);
                const value = row.metrics[id];
                return (
                  <TableCell className={choices || isSigned ? getTone(value) : undefined} key={id}>
                    {formatMetric(id, value)}
                  </TableCell>
                );
              })}
              <TableCell>{row.industry}</TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </FiguresTable>
  );
}
