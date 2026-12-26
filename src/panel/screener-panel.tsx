import { PlusIcon } from 'lucide-react';
import { useMemo, useState, type SubmitEvent } from 'react';
import { fetch } from 'void/client';
import { Button } from '#components/ui/button';
import { Field, FieldDescription, FieldLabel } from '#components/ui/field';
import { Input } from '#components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '#components/ui/popover';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '#components/ui/toggle-group';
import {
  getMetric,
  METRIC_GROUPS,
  METRIC_IDS,
  pickStocks,
  sortStocks,
  type MetricGroup,
  type MetricId,
  type ScreenConditions,
  type ScreenOrder,
  type ScreenRange,
  type ScreenRow,
} from '../market/screening.ts';
import { unwrap } from '../rpc/envelope.ts';
import { PRICE_DAYS, type ScreeningStatus } from '../rpc/screening-status.ts';
import type { ScreenTable } from '../server/screening.ts';
import { formatNumber } from './figures.ts';
import type { TabProps } from './market-panel.tsx';
import { PanelMessage } from './panel-message.tsx';
import { RangePill } from './range-pill.tsx';
import { RefetchButton } from './refetch-button.tsx';
import { ScreenPicker } from './screen-picker.tsx';
import { StockTable } from './stock-table.tsx';
import { useRequest } from './use-request.ts';
import { useScreening } from './use-screening.ts';

type View = 'overview' | Exclude<MetricGroup, 'price'>;

interface ScreenerState {
  conditions: ScreenConditions;
  order: ScreenOrder;
  view: View;
}

const STATE_KEY = 'market-watch:screener';
const NO_CONDITIONS: ScreenConditions = { industry: null, ranges: [] };
const START: ScreenerState = {
  conditions: NO_CONDITIONS,
  order: { isDescending: true, metric: 'turnover' },
  view: 'overview',
};

const GROUPS = Object.entries(METRIC_GROUPS) as [MetricGroup, string][];
const VIEWS: { id: View; label: string }[] = [
  { id: 'overview', label: '總覽' },
  ...GROUPS.flatMap(([id, label]) => (id === 'price' ? [] : [{ id, label }])),
];
const OVERVIEW: MetricId[] = [
  'volume',
  'volumeRatio',
  'turnover',
  'foreign',
  'trust',
  'peRatio',
  'dividendYield',
  'revenueYear',
];

const fetchScreenTable = async (signal: AbortSignal): Promise<ScreenTable> =>
  unwrap(await fetch('/api/list-stock-metrics', { signal }));

const readState = (): ScreenerState => {
  const stored = localStorage.getItem(STATE_KEY);
  return stored ? { ...START, ...JSON.parse(stored) } : START;
};

/** What a view shows; the overview has what the stocks were picked by as well. */
const getColumns = (view: View, ranges: ScreenRange[]): MetricId[] => {
  const shown =
    view === 'overview'
      ? [...ranges.map(({ metric }) => metric), ...OVERVIEW]
      : METRIC_IDS.filter((id) => getMetric(id).group === view);
  return [...new Set<MetricId>(['close', 'change', ...shown])];
};

const listIndustries = (rows: ScreenRow[]): string[] =>
  [...new Set(rows.map(({ industry }) => industry))].toSorted((a, b) =>
    a.localeCompare(b, 'zh-TW'),
  );

function IndustrySelect({
  industries,
  onPick,
  value,
}: {
  industries: string[];
  onPick: (industry: string | null) => void;
  value: string | null;
}) {
  const items = [
    { label: '全部產業', value: null },
    ...industries.map((industry) => ({ label: industry, value: industry })),
  ];
  return (
    <Select items={items} onValueChange={onPick} value={value}>
      <SelectTrigger aria-label="產業" size="sm">
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="start" alignItemWithTrigger={false} className="w-auto">
        <SelectGroup>
          {items.map((item) => (
            <SelectItem key={item.label} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

function MetricSelect({
  onPick,
  used,
}: {
  onPick: (metric: MetricId) => void;
  used: Set<MetricId>;
}) {
  return (
    <Select<MetricId>
      onValueChange={(metric) => {
        if (metric) {
          onPick(metric);
        }
      }}
      value={null}
    >
      <SelectTrigger aria-label="新增條件" size="sm">
        <PlusIcon />
        條件
      </SelectTrigger>
      <SelectContent align="start" alignItemWithTrigger={false} className="w-auto">
        {GROUPS.map(([group, label]) => (
          <SelectGroup key={group}>
            <SelectLabel>{label}</SelectLabel>
            {METRIC_IDS.filter((id) => getMetric(id).group === group).map((id) => (
              <SelectItem disabled={used.has(id)} key={id} value={id}>
                {getMetric(id).label}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}

const describeProgress = ({ done, total }: ScreeningStatus): string =>
  `已抓 ${formatNumber(done)} / ${formatNumber(total)} 份`;

/** Asks how many trading days of prices to keep. */
function DaysForm({
  action,
  days,
  onSubmit,
}: {
  action: string;
  days: number;
  onSubmit: (days: number) => void;
}) {
  const submit = (event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault();
    onSubmit(Number(new FormData(event.currentTarget).get('days')));
  };
  return (
    <form className="flex flex-col gap-3" onSubmit={submit}>
      <Field>
        <FieldLabel htmlFor="screening-days">日 K 保留的交易日數</FieldLabel>
        <Input
          defaultValue={days}
          id="screening-days"
          max={PRICE_DAYS.most}
          min={PRICE_DAYS.least}
          name="days"
          required
          type="number"
        />
        <FieldDescription>
          {PRICE_DAYS.least} 到 {formatNumber(PRICE_DAYS.most)}，預設 {PRICE_DAYS.usual}
          。少於 241 天時，240 日的指標會空缺，少於 240 天時距一年高低點也會空缺。超過天數的日 K
          會刪掉，之後調大要重抓。
        </FieldDescription>
      </Field>
      <Button className="self-start" size="sm" type="submit">
        {action}
      </Button>
    </form>
  );
}

/** What the screener says before it was ever filled, which takes the user's word. */
function FirstRun({
  onStart,
  status,
}: {
  onStart: (days: number) => void;
  status?: ScreeningStatus;
}) {
  if (status?.isRunning) {
    return (
      <PanelMessage title={`正在抓全市場資料，${describeProgress(status)}`}>
        關掉這一頁也會繼續抓，本機伺服器要開著。抓完會自動顯示。
      </PanelMessage>
    );
  }
  return (
    <PanelMessage
      action={
        <DaysForm
          action="開始抓取"
          days={status?.days ?? PRICE_DAYS.usual}
          key={status?.days}
          onSubmit={onStart}
        />
      }
      title="選股要先抓全市場資料"
    >
      抓 {PRICE_DAYS.usual} 個交易日的日 K 約 500 次請求、25
      分鐘，天數越多越久。之後打開只補新的交易日。
      {status?.failure ? ` 上次：${status.failure}。` : null}
    </PanelMessage>
  );
}

/** Picks Taiwan stocks by their prices, chips and fundamentals as of the last close. */
export function ScreenerPanel({ listed, onSymbolOpen, onWatchlistAdd, symbol }: TabProps) {
  const [version, setVersion] = useState(0);
  const { data, error, isLoading } = useRequest(`stock-metrics|${version}`, fetchScreenTable);
  const { start, status } = useScreening(() => setVersion((current) => current + 1));
  const [state, setState] = useState(readState);
  const [isDaysOpen, setIsDaysOpen] = useState(false);
  const [openMetric, setOpenMetric] = useState<MetricId | null>(null);
  const { conditions, order, view } = state;
  const { industry, ranges } = conditions;

  const industries = useMemo(() => listIndustries(data?.rows ?? []), [data]);
  const picked = useMemo(
    () => sortStocks(pickStocks(data?.rows ?? [], conditions), order),
    [conditions, data, order],
  );

  const change = (changes: Partial<ScreenerState>): void => {
    const next = { ...state, ...changes };
    setState(next);
    localStorage.setItem(STATE_KEY, JSON.stringify(next));
  };
  const changeRanges = (next: ScreenRange[]): void =>
    change({ conditions: { ...conditions, ranges: next } });

  if (isLoading) {
    return null;
  }
  if (error) {
    return <PanelMessage title="選股資料讀取失敗">重新整理頁面再試一次。</PanelMessage>;
  }
  if (!data?.date) {
    return <FirstRun onStart={(days) => void start('button', days)} status={status} />;
  }

  return (
    <div className="flex h-full flex-col gap-1.5 px-3 pt-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <ScreenPicker conditions={conditions} onPick={(next) => change({ conditions: next })} />
        <IndustrySelect
          industries={industries}
          onPick={(next) => change({ conditions: { ...conditions, industry: next } })}
          value={industry}
        />
        {ranges.map((range) => (
          <RangePill
            isOpen={openMetric === range.metric}
            key={range.metric}
            onChange={(next) =>
              changeRanges(ranges.map((other) => (other.metric === next.metric ? next : other)))
            }
            onOpenChange={(isOpen) => setOpenMetric(isOpen ? range.metric : null)}
            onRemove={() => changeRanges(ranges.filter(({ metric }) => metric !== range.metric))}
            range={range}
          />
        ))}
        <MetricSelect
          onPick={(metric) => {
            changeRanges([...ranges, { max: null, metric, min: null }]);
            setOpenMetric(metric);
          }}
          used={new Set(ranges.map(({ metric }) => metric))}
        />
        {ranges.length > 0 || industry ? (
          <Button onClick={() => change({ conditions: NO_CONDITIONS })} size="sm" variant="ghost">
            清除
          </Button>
        ) : null}
      </div>
      <div className="flex items-center justify-between gap-3">
        <ToggleGroup
          aria-label="欄位"
          onValueChange={([id]) => {
            if (id) {
              change({ view: id as View });
            }
          }}
          size="sm"
          spacing={1}
          value={[view]}
        >
          {VIEWS.map(({ id, label }) => (
            <ToggleGroupItem key={id} value={id}>
              {label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>
            {formatNumber(picked.length)} 檔符合，共 {formatNumber(data.rows.length)} 檔。
            {data.date.replaceAll('-', '/')} 收盤
          </span>
          {status?.isRunning ? (
            <span>更新中，{describeProgress(status)}</span>
          ) : (
            <>
              {status ? (
                <Popover onOpenChange={setIsDaysOpen} open={isDaysOpen}>
                  <PopoverTrigger render={<Button size="xs" variant="outline" />}>
                    近 {formatNumber(status.days)} 日
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-64">
                    <DaysForm
                      action="套用並補抓"
                      days={status.days}
                      onSubmit={(days) => {
                        setIsDaysOpen(false);
                        void start('button', days);
                      }}
                    />
                  </PopoverContent>
                </Popover>
              ) : null}
              <RefetchButton refetch={() => start('refetch')} />
            </>
          )}
          {status?.failure ? <span className="text-destructive">{status.failure}</span> : null}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        用未還原價計算：{status ? `近 ${formatNumber(status.days)} 個交易日` : '計算窗口'}
        內曾除權息、減資或分割的股票，60／240 日漲跌幅、60／240
        日線乖離、均線排列與距一年高低點皆會失真。
      </p>
      <StockTable
        listed={listed}
        metrics={getColumns(view, ranges)}
        onOrderChange={(next) => change({ order: next })}
        onSymbolOpen={onSymbolOpen}
        onWatchlistAdd={onWatchlistAdd}
        order={order}
        rows={picked}
        symbol={symbol}
      />
    </div>
  );
}
