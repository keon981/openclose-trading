import type { IndicatorParamValues, Theme } from '@tradecanvas/chart';
import { Activity, useState, type ReactNode } from 'react';
import { usePanelRef } from 'react-resizable-panels';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '#components/ui/resizable';
import { ToggleGroup, ToggleGroupItem } from '#components/ui/toggle-group';
import type { BacktestStore } from '../chart/backtest-store.ts';
import { BacktestPanel } from './backtest-panel.tsx';
import { ChipsPanel } from './chips-panel.tsx';
import { CollectionNote } from './collection-note.tsx';
import { DerivativesPanel } from './derivatives-panel.tsx';
import { ScreenerPanel } from './screener-panel.tsx';

export interface TabProps {
  /** What the strategies on the chart did. */
  backtests: BacktestStore;
  /** The symbols of the open watchlist. */
  listed: string[];
  /** Loads the bars from before those on the chart. */
  onHistoryLoad: () => Promise<void>;
  onIndicatorAdd: (id: string, params?: IndicatorParamValues) => void;
  /** Opens the settings of an indicator on the chart. */
  onSettingsOpen: (instanceId: string) => void;
  onSymbolOpen: (symbol: string) => void;
  /** Scrolls the chart to a time. */
  onTimeOpen: (time: number) => void;
  onWatchlistAdd: (symbol: string) => void;
  /** The symbol on the chart. */
  symbol: string;
  theme: Theme;
}

interface MarketPanelProps extends TabProps {
  chart: ReactNode;
}

const TABS = [
  { content: ScreenerPanel, id: 'screener', label: '選股' },
  { content: ChipsPanel, id: 'chips', label: '籌碼' },
  { content: DerivativesPanel, id: 'derivatives', label: '期權' },
  { content: BacktestPanel, id: 'backtest', label: '回測' },
];

const HEIGHT_KEY = 'market-watch:panel-height';
const TAB_KEY = 'market-watch:panel-tab';

const readHeight = (): string => `${localStorage.getItem(HEIGHT_KEY) ?? 40}%`;

/** The chart, and under it the panel its tabs open and close, as TradingView has them. */
export function MarketPanel({ chart, ...tabProps }: MarketPanelProps) {
  const panel = usePanelRef();
  const [openTab, setOpenTab] = useState(() => localStorage.getItem(TAB_KEY));
  const [visited, setVisited] = useState(() => new Set(openTab ? [openTab] : []));

  const showTab = (id: string | null): void => {
    setOpenTab(id);
    if (id) {
      localStorage.setItem(TAB_KEY, id);
      setVisited((current) => new Set(current).add(id));
    } else {
      localStorage.removeItem(TAB_KEY);
    }
  };

  const pickTab = (id: string | undefined): void => {
    showTab(id ?? null);
    panel.current?.resize(id ? readHeight() : 0);
  };

  return (
    <div className="flex h-dvh flex-col">
      <ResizablePanelGroup
        className="min-h-0 flex-1"
        onLayoutChanged={({ tabs }) => {
          if (tabs > 0) {
            localStorage.setItem(HEIGHT_KEY, String(tabs));
          }
        }}
        orientation="vertical"
      >
        <ResizablePanel id="chart" minSize={200}>
          {chart}
        </ResizablePanel>
        <ResizableHandle />
        <ResizablePanel
          collapsible
          defaultSize={openTab ? readHeight() : 0}
          id="tabs"
          minSize={160}
          onResize={({ inPixels }) => {
            if (inPixels === 0 && openTab) {
              showTab(null);
            }
          }}
          panelRef={panel}
        >
          {TABS.filter(({ id }) => visited.has(id)).map(({ content: Content, id }) => (
            <Activity key={id} mode={id === openTab ? 'visible' : 'hidden'}>
              <Content {...tabProps} />
            </Activity>
          ))}
        </ResizablePanel>
      </ResizablePanelGroup>
      <div className="flex items-center justify-between border-t px-1 py-0.5 pr-3">
        <ToggleGroup
          aria-label="面板"
          onValueChange={([id]) => pickTab(id)}
          size="sm"
          spacing={1}
          value={openTab ? [openTab] : []}
        >
          {TABS.map(({ id, label }) => (
            <ToggleGroupItem key={id} value={id}>
              {label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <CollectionNote />
      </div>
    </div>
  );
}
