import type { WatchlistList } from '@tradecanvas/chart/widget';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Quote } from '../fate/views.ts';
import { MarketPanel } from '../panel/market-panel.tsx';
import type { StoredLayoutSummary } from '../rpc/personal-data.ts';
import { BacktestStore } from './backtest-store.ts';
import { createMarketWidget, type MarketWidget } from './market-widget.ts';
import { QuoteBridge } from './quote-bridge.tsx';
import { isDarkTheme, readTheme, storeTheme } from './theme.ts';

interface MarketChartProps {
  lastLayout?: StoredLayoutSummary;
  lists: WatchlistList[];
  onListsChange: (lists: WatchlistList[]) => void;
}

const ACTIVE_LIST_KEY = 'market-watch:active-list';
const DEFAULT_SYMBOL = '2330';

/** The chart, with the symbols on screen (the open list's and the chart's own) kept live. */
export function MarketChart({ lastLayout, lists, onListsChange }: MarketChartProps) {
  const container = useRef<HTMLDivElement>(null);
  const widget = useRef<MarketWidget>(null);
  const [start] = useState(() => {
    const activeId = localStorage.getItem(ACTIVE_LIST_KEY);
    const activeList = lists.find(({ id }) => id === activeId) ?? lists[0];
    const symbol = lastLayout?.symbol ?? DEFAULT_SYMBOL;
    return { activeList, lastLayout, lists, symbol, theme: readTheme() };
  });
  const [backtests] = useState(() => new BacktestStore());
  const [symbol, setSymbol] = useState(start.symbol);
  const [listed, setListed] = useState(start.activeList.symbols);
  const [theme, setTheme] = useState(start.theme);
  const symbols = useMemo(() => [...new Set([symbol, ...listed])], [listed, symbol]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDarkTheme(theme));
    storeTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (!container.current) {
      return;
    }
    const created = createMarketWidget(container.current, {
      ...start,
      activeList: start.activeList.id,
      backtests,
      onListsChange: (next, activeId) => {
        localStorage.setItem(ACTIVE_LIST_KEY, activeId);
        setListed(next.find(({ id }) => id === activeId)?.symbols ?? []);
        onListsChange(next);
      },
      onSymbolChange: setSymbol,
      onThemeChange: setTheme,
    });
    widget.current = created;
    return () => {
      widget.current = null;
      created.destroy();
    };
  }, [backtests, onListsChange, start]);

  const reportOutage = useCallback(() => widget.current?.reportOutage(), []);
  const showQuote = useCallback((quote: Quote) => widget.current?.showQuote(quote), []);

  return (
    <>
      <MarketPanel
        backtests={backtests}
        chart={<div className="h-full" ref={container} />}
        listed={listed}
        onHistoryLoad={async () => widget.current?.loadHistory()}
        onIndicatorAdd={(id, params) => widget.current?.addIndicator(id, params)}
        onSettingsOpen={(instanceId) => widget.current?.openIndicatorSettings(instanceId)}
        onSymbolOpen={(id) => widget.current?.openSymbol(id)}
        onTimeOpen={(time) => widget.current?.showTime(time)}
        onWatchlistAdd={(id) => widget.current?.addToWatchlist(id)}
        symbol={symbol}
        theme={theme}
      />
      <QuoteBridge onOutage={reportOutage} onQuote={showQuote} symbols={symbols} />
    </>
  );
}
