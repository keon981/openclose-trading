import { PlusIcon, SettingsIcon } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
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
import { isAdjusted, isFuturesAdjusted } from '../chart/adjustment-switch.ts';
import { isIntraday } from '../market/bars.ts';
import type { StrategyResult } from '../chart/backtest-store.ts';
import { STRATEGIES } from '../chart/strategies.ts';
import { isTaiwanFutures } from '../market/taiwan-futures.ts';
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
const describeSpan = (result: StrategyResult, isLoading: boolean): string => {
  const { bars, barsBefore, currency, from, hasDividends, note, timeframe, timeZone, to } = result;
  const format = new Intl.DateTimeFormat('zh-TW', { dateStyle: 'short', timeZone });
  // Bars of a Taiwan stock within the day are never adjusted.
  const isShownAdjusted = isAdjusted() && !(currency === 'TWD' && isIntraday(timeframe));
  const isCutShort = barsBefore === 0 && !isLoading;
  const days = `${format.format(from)}${isCutShort ? '（已載入的最早 K 線）' : ''}–${format.format(to)}`;
  return [
    timeframe,
    ...(bars > 0 ? [days, `${formatNumber(bars)} 根 K 線`] : ['回測區間裡沒有 K 線']),
    ...(hasDividends ? [isShownAdjusted ? '已還原除權息' : '未還原除權息'] : []),
    ...(isTaiwanFutures(result.symbol)
      ? [isFuturesAdjusted() ? '已調整換月價差（B-ADJ）' : '未調整換月價差']
      : []),
    ...(note ? [note] : []),
  ].join('，');
};

/** What the strategies on the chart would have made of the days they are set to. */
export function BacktestPanel({
  backtests,
  onBacktestSettingsOpen,
  onIndicatorAdd,
  onTimeOpen,
  symbol,
  theme,
}: TabProps) {
  const all = useSyncExternalStore(backtests.subscribe, backtests.getSnapshot);
  const isLoading = useSyncExternalStore(backtests.subscribe, backtests.getIsLoading);
  const [picked, setPicked] = useState<string | null>(null);
  const [view, setView] = useState('report');

  const results = [...all.values()].filter((result) => result.symbol === symbol);
  const result = results.find(({ instanceId }) => instanceId === picked) ?? results.at(-1);
  const add = (id: string): void => {
    setPicked(null);
    onIndicatorAdd(id);
  };

  if (all.size === 0) {
    return (
      <PanelMessage action={<StrategyAdd onAdd={add} />} title="圖上還沒有策略">
        選一個策略加到圖上，就會從 2015 年回測到最新一根 K 線，區間可以在策略設定裡改。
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
          aria-label="回測設定"
          onClick={() => onBacktestSettingsOpen(result.instanceId)}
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
        <span className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
          {isLoading ? <Spinner aria-label="載入更早的 K 線" /> : null}
          {describeSpan(result, isLoading)}
        </span>
      </div>
      {view === 'report' ? (
        <BacktestReport key={result.instanceId} result={result} theme={theme} />
      ) : (
        <TradesTable key={result.instanceId} onTimeOpen={onTimeOpen} result={result} />
      )}
    </div>
  );
}
