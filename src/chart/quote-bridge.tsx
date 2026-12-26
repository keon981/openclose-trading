import { Suspense, useEffect, useRef, useState } from 'react';
import { useLiveView, useRequest, view, type ViewRef } from 'react-fate';
import { fetch } from 'void/client';
import type { Quote } from '../fate/views.ts';
import type { SymbolMatch } from '../market/types.ts';
import { unwrap } from '../rpc/envelope.ts';

interface QuoteBridgeProps {
  /** Whether the stocks of Taiwan are to be live. */
  isLive: boolean;
  /** The server keeps them live. */
  onLiveConfirm: () => void;
  /** The server cannot keep them live. */
  onLiveRefuse: (reason: string) => void;
  onOutage: () => void;
  onQuote: (quote: Quote) => void;
  symbols: string[];
}

/** The server stops polling a symbol 90 seconds after the last page asked for it. */
const RENEW_EVERY = 30_000;
/** While live, a page asks more often: that is how it learns that the broker refused. */
const RENEW_LIVE_EVERY = 5000;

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
export function QuoteBridge({
  isLive,
  onLiveConfirm,
  onLiveRefuse,
  onOutage,
  onQuote,
  symbols,
}: QuoteBridgeProps) {
  const [items, setItems] = useState<SymbolMatch[]>([]);
  const isOpening = useRef(true);
  const isLiveKnown = useRef(false);

  useEffect(() => {
    let isCurrent = true;
    const renew = async (): Promise<void> => {
      try {
        const live = isLive ? (isLiveKnown.current ? 'keep' : 'start') : 'off';
        const body = { isOpening: isOpening.current, live, symbols } as const;
        const known = unwrap(await fetch('/api/watch-quotes', { body, method: 'POST' }));
        isOpening.current = false;
        if (isCurrent) {
          // Turned down, the server only tries again when told to start.
          isLiveKnown.current = isLive && !known.refusal;
          setItems(known.items);
          if (known.refusal) {
            onLiveRefuse(known.refusal);
          } else if (isLive) {
            onLiveConfirm();
          }
        }
      } catch (error) {
        console.warn('Quotes are not coming in:', error);
        if (isCurrent) {
          onOutage();
        }
      }
    };
    void renew();
    const timer = setInterval(() => void renew(), isLive ? RENEW_LIVE_EVERY : RENEW_EVERY);
    return () => {
      isCurrent = false;
      clearInterval(timer);
    };
  }, [isLive, onLiveConfirm, onLiveRefuse, onOutage, symbols]);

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
