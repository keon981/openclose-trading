import { Suspense, useEffect, useState } from 'react';
import { useLiveView, useRequest, view, type ViewRef } from 'react-fate';
import { fetch } from 'void/client';
import type { Quote } from '../fate/views.ts';
import type { SymbolMatch } from '../market/types.ts';
import { unwrap } from '../rpc/envelope.ts';

interface QuoteBridgeProps {
  onOutage: () => void;
  onQuote: (quote: Quote) => void;
  symbols: string[];
}

/** The server stops polling a symbol 90 seconds after the last page asked for it. */
const RENEW_EVERY = 30_000;

const QuoteView = view<Quote>()({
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

function LiveQuote({
  onQuote,
  quote: quoteRef,
}: Pick<QuoteBridgeProps, 'onQuote'> & { quote: ViewRef<'Quote'> }) {
  const quote = useLiveView(QuoteView, quoteRef);
  useEffect(() => onQuote(quote), [onQuote, quote]);
  return null;
}

function QuoteListener({ id, onQuote }: Pick<QuoteBridgeProps, 'onQuote'> & { id: string }) {
  const { quotes } = useRequest(
    { quotes: { ids: [id], view: QuoteView } },
    { mode: 'stale-while-revalidate' },
  );
  return quotes.map((quote) => <LiveQuote key={quote.id} onQuote={onQuote} quote={quote} />);
}

/** Rows show a bare code, and a Taiwan code says little without the company's name. */
function WatchlistNames({ items }: { items: SymbolMatch[] }) {
  // A crypto pair's code already is its name.
  const named = items.filter(({ type }) => type !== 'crypto');
  const rules = named.map(
    ({ id, name }) =>
      `.tcw-watchlist-row[data-symbol="${CSS.escape(id)}"] .tcw-watchlist-ticker::after{content:"${CSS.escape(name)}"}`,
  );
  return <style>{rules.join('\n')}</style>;
}

/** Has the server poll `symbols` and hands every price it pushes to `onQuote`. */
export function QuoteBridge({ onOutage, onQuote, symbols }: QuoteBridgeProps) {
  const [items, setItems] = useState<SymbolMatch[]>([]);

  useEffect(() => {
    let isCurrent = true;
    const renew = async (): Promise<void> => {
      try {
        const known = unwrap(
          await fetch('/api/watch-quotes', { body: { symbols }, method: 'POST' }),
        );
        if (isCurrent) {
          setItems(known);
        }
      } catch (error) {
        console.warn('Quotes are not coming in:', error);
        if (isCurrent) {
          onOutage();
        }
      }
    };
    void renew();
    const timer = setInterval(() => void renew(), RENEW_EVERY);
    return () => {
      isCurrent = false;
      clearInterval(timer);
    };
  }, [onOutage, symbols]);

  return (
    <>
      <WatchlistNames items={items} />
      {items.map(({ id }) => (
        <Suspense key={id}>
          <QuoteListener id={id} onQuote={onQuote} />
        </Suspense>
      ))}
    </>
  );
}
