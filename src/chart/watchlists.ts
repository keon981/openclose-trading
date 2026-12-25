import type { WatchlistList } from '@tradecanvas/chart/widget';
import { useFateClient, view } from 'react-fate';
import type { Watchlist } from '../fate/views.ts';

type AppFateClient = ReturnType<typeof useFateClient>;

const WatchlistView = view<Watchlist>()({ id: true, name: true, symbols: true });

/** As many lists as the chart allows. */
const MAX_LISTS = 50;

/** What a first visit starts with: one list for each market. */
const DEFAULT_LISTS: WatchlistList[] = [
  { id: 'tw', name: '台股', symbols: ['^TWII', '0050', '2330', '2317', '2454', '2308', '2881'] },
  { id: 'us', name: '美股', symbols: ['^GSPC', '^IXIC', '^SOX', 'AAPL', 'NVDA', 'TSLA', 'TSM'] },
  { id: 'futures', name: '美國期貨', symbols: ['ES=F', 'NQ=F', 'YM=F', 'GC=F', 'CL=F'] },
  { id: 'crypto', name: '加密貨幣', symbols: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT'] },
];

const describeList = ({ name, symbols }: WatchlistList, position: number): string =>
  JSON.stringify([position, name, symbols]);

/** Returns a function that stores what differs between the lists it was last given and the next. */
export const createWatchlistSaver = (
  fate: AppFateClient,
  stored: WatchlistList[],
): ((lists: WatchlistList[]) => void) => {
  let last = new Map(stored.map((list, position) => [list.id, describeList(list, position)]));
  let tail: Promise<unknown> = Promise.resolve();
  // One change at a time, so the last one asked for is the last one stored.
  const enqueue = (change: () => Promise<unknown>): void => {
    tail = tail
      .then(change)
      .catch((error: unknown) => console.error('A watchlist was not saved:', error));
  };

  return (lists) => {
    const next = new Map<string, string>();
    lists.forEach((list, position) => {
      const { id, name, symbols } = list;
      next.set(id, describeList(list, position));
      if (last.get(id) !== next.get(id)) {
        enqueue(() => fate.mutations.watchlist.save({ input: { id, name, position, symbols } }));
      }
    });
    for (const id of last.keys()) {
      if (!next.has(id)) {
        enqueue(() => fate.mutations.watchlist.remove({ input: { id } }));
      }
    }
    last = next;
  };
};

/** The user's watchlists with the function that keeps them; a first visit gets the default ones. */
export const loadWatchlists = async (
  fate: AppFateClient,
): Promise<{ lists: WatchlistList[]; saveLists: (lists: WatchlistList[]) => void }> => {
  const { watchlists } = await fate.request({
    watchlists: { args: { first: MAX_LISTS }, list: WatchlistView },
  });
  const snapshots = await Promise.all(
    watchlists.map((watchlist) => fate.readView(WatchlistView, watchlist)),
  );
  const stored = snapshots.map(({ data: { id, name, symbols } }) => ({ id, name, symbols }));
  const saveLists = createWatchlistSaver(fate, stored);
  if (stored.length > 0) {
    return { lists: stored, saveLists };
  }
  saveLists(DEFAULT_LISTS);
  return { lists: DEFAULT_LISTS, saveLists };
};
