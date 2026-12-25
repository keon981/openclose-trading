import { HistoryIcon, PlusIcon, SettingsIcon } from 'lucide-react';
import { useState, useSyncExternalStore, useTransition } from 'react';
import { Button } from '#components/ui/button';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import { Spinner } from '#components/ui/spinner';
import { ToggleGroup, ToggleGroupItem } from '#components/ui/toggle-group';
import { isAdjusted } from '../chart/adjustment-switch.ts';
import type { StrategyResult } from '../chart/backtest-store.ts';
import { STRATEGIES } from '../chart/strategies.ts';
import { BacktestReport } from './backtest-report.tsx';
import { formatNumber } from './figures.ts';
import type { TabProps } from './market-panel.tsx';
import { PanelMessage } from './panel-message.tsx';
import { TradesTable } from './trades-table.tsx';

const VIEWS = [
  { id: 'report', label: '績效' },
  { id: 'trades', label: '交易明細' },
];

function StrategyAdd({ onAdd }: { onAdd: (id: string) => void }) {
  return (
    <Select<string>
      onValueChange={(id) => {
        if (id) {
          onAdd(id);
        }
      }}
      value={null}
    >
      <SelectTrigger aria-label="加入策略" size="sm">
        <PlusIcon />
        策略
      </SelectTrigger>
      <SelectContent align="start" alignItemWithTrigger={false} className="w-auto">
        <SelectGroup>
          {STRATEGIES.map(({ id, name }) => (
            <SelectItem key={id} value={id}>
              {name}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

function StrategySelect({
  onPick,
  results,
  value,
}: {
  onPick: (instanceId: string | null) => void;
  results: StrategyResult[];
  value: string;
}) {
  const items = results.map(({ instanceId, name }) => ({ label: name, value: instanceId }));
  return (
    <Select items={items} onValueChange={onPick} value={value}>
      <SelectTrigger aria-label="圖上的策略" size="sm">
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="start" alignItemWithTrigger={false} className="w-auto">
        <SelectGroup>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

/** What the results are of. */
const describeSpan = ({
  bars,
  from,
  hasDividends,
  note,
  timeframe,
  timeZone,
  to,
}: StrategyResult): string => {
  const format = new Intl.DateTimeFormat('zh-TW', { dateStyle: 'short', timeZone });
  return [
    timeframe,
    `${format.format(from)}–${format.format(to)}`,
    `${formatNumber(bars)} 根 K 線`,
    ...(hasDividends ? [isAdjusted() ? '已還原除權息' : '未還原除權息'] : []),
    ...(note ? [note] : []),
  ].join('，');
};

/** What the strategies on the chart would have made of the bars it has loaded. */
export function BacktestPanel({
  backtests,
  onHistoryLoad,
  onIndicatorAdd,
  onSettingsOpen,
  onTimeOpen,
  symbol,
  theme,
}: TabProps) {
  const all = useSyncExternalStore(backtests.subscribe, backtests.getSnapshot);
  const [picked, setPicked] = useState<string | null>(null);
  const [view, setView] = useState('report');
  const [isLoading, startLoading] = useTransition();

  const results = [...all.values()].filter((result) => result.symbol === symbol);
  const result = results.find(({ instanceId }) => instanceId === picked) ?? results.at(-1);
  const add = (id: string): void => {
    setPicked(null);
    onIndicatorAdd(id);
  };

  if (all.size === 0) {
    return (
      <PanelMessage action={<StrategyAdd onAdd={add} />} title="圖上還沒有策略">
        選一個策略加到圖上，就會用圖上的 K 線回測。
      </PanelMessage>
    );
  }
  if (!result) {
    return null;
  }

  return (
    <div className="flex h-full flex-col gap-1.5 px-3 pt-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <StrategySelect onPick={setPicked} results={results} value={result.instanceId} />
        <Button
          aria-label="策略設定"
          onClick={() => onSettingsOpen(result.instanceId)}
          size="icon-sm"
          variant="ghost"
        >
          <SettingsIcon />
        </Button>
        <StrategyAdd onAdd={add} />
        <ToggleGroup
          aria-label="檢視"
          onValueChange={([id]) => {
            if (id) {
              setView(id);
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
        <span className="ml-auto text-xs text-muted-foreground">{describeSpan(result)}</span>
        <Button
          disabled={isLoading}
          onClick={() => startLoading(onHistoryLoad)}
          size="sm"
          variant="outline"
        >
          {isLoading ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <HistoryIcon data-icon="inline-start" />
          )}
          載入更早的 K 線
        </Button>
      </div>
      {view === 'report' ? (
        <BacktestReport key={result.instanceId} result={result} theme={theme} />
      ) : (
        <TradesTable key={result.instanceId} onTimeOpen={onTimeOpen} result={result} />
      )}
    </div>
  );
}
