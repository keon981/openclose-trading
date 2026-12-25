import { dataView, list, type Entity } from '@nkzw/fate/server';
import type { quote, watchlist } from '../../db/schema.ts';

type QuoteRow = typeof quote.$inferSelect;
type WatchlistRow = typeof watchlist.$inferSelect;

export const quoteDataView = dataView<QuoteRow>('Quote')({
  change: true,
  changePercent: true,
  high: true,
  id: true,
  isMarketClosed: true,
  last: true,
  low: true,
  open: true,
  prevClose: true,
  time: true,
  volume: true,
});

export const watchlistDataView = dataView<WatchlistRow>('Watchlist')({
  id: true,
  name: true,
  position: true,
  symbols: true,
});

export type Quote = Entity<typeof quoteDataView, 'Quote'>;
export type Watchlist = Entity<typeof watchlistDataView, 'Watchlist'>;

export const Root = {
  quotes: list(quoteDataView),
  watchlists: list(watchlistDataView, { orderBy: [{ position: 'asc' }, { id: 'asc' }] }),
};
