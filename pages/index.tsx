import '../src/app.css';
import { Component, Suspense, use, useState, type ReactNode } from 'react';
import { useFateClient } from 'react-fate';
import { VoidFateClient } from 'void-fate/react';
import { fetchLayouts } from '../src/chart/layout-storage.ts';
import { MarketChart } from '../src/chart/market-chart.tsx';
import { loadWatchlists } from '../src/chart/watchlists.ts';

const loadPage = async (fate: ReturnType<typeof useFateClient>) => {
  const [layouts, watchlists] = await Promise.all([fetchLayouts(), loadWatchlists(fate)]);
  return { lastLayout: layouts.at(0), ...watchlists };
};

class LoadBoundary extends Component<{ children: ReactNode }, { hasFailed: boolean }> {
  override state = { hasFailed: false };

  static getDerivedStateFromError(): { hasFailed: boolean } {
    return { hasFailed: true };
  }

  override render(): ReactNode {
    if (!this.state.hasFailed) {
      return this.props.children;
    }
    return <p className="p-6">資料載入失敗。請確認 PostgreSQL 已經啟動，再重新整理這個頁面。</p>;
  }
}

function LoadedPage({ page }: { page: ReturnType<typeof loadPage> }) {
  const { lastLayout, lists, saveLists } = use(page);
  return <MarketChart lastLayout={lastLayout} lists={lists} onListsChange={saveLists} />;
}

function MarketPage() {
  const fate = useFateClient();
  const [page] = useState(() => loadPage(fate));
  return (
    <LoadBoundary>
      <Suspense>
        <LoadedPage page={page} />
      </Suspense>
    </LoadBoundary>
  );
}

export default function HomePage() {
  return (
    <VoidFateClient origin={window.location.origin}>
      <MarketPage />
    </VoidFateClient>
  );
}
