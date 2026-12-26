import type { ChartWidget } from '@tradecanvas/chart/widget';
import { fetch } from 'void/client';
import type { BarSource, Instrument } from '../market/types.ts';
import { unwrap } from '../rpc/envelope.ts';
import { isAdjusted } from './adjustment-switch.ts';
import type { ChartSource, MarketFeed } from './data-feed.ts';
import { followInstrument } from './follow-instrument.ts';

const SOURCE_NAMES: Record<BarSource, string> = {
  binance: 'Binance',
  finmind: 'FinMind',
  fubon: '富邦',
  fugle: '富果',
  yahoo: 'Yahoo',
};

/** As long as FinMind is left alone once it has run out of requests. */
const TELL_AGAIN = 10 * 60_000;

/**
 * Names the source of the bars on the status bar, with a button that gets the daily bars of a
 * Taiwan stock again, and tells when another source stands in for the usual one.
 */
export const addSourceStatus = (widget: ChartWidget, feed: MarketFeed, symbol: string): void => {
  const chart = widget.getChart();
  let market: Instrument['market'] | undefined;
  /** When each thing was last told. */
  const toldAt = new Map<string, number>();

  const tell = (about: string, text: string): void => {
    if (Date.now() - (toldAt.get(about) ?? 0) > TELL_AGAIN) {
      toldAt.set(about, Date.now());
      widget.toast(text);
    }
  };

  const refetch = async (button: HTMLButtonElement): Promise<void> => {
    const asked = chart.getSymbol();
    button.disabled = true;
    try {
      const body = { isAdjusted: isAdjusted(), symbol: asked };
      unwrap(await fetch('/api/refetch-bars', { body, method: 'POST' }));
      widget.toast(`${asked} 已重新抓取`);
      if (chart.getSymbol() === asked) {
        void widget.setTimeframe(widget.getTimeframe());
      }
    } catch (error) {
      widget.toast(error instanceof Error ? error.message : '重新抓取失敗', 'error');
    } finally {
      button.disabled = false;
    }
  };

  const name = widget.addStatusBarItem({
    id: 'bar-source',
    label: 'K 線的資料來源',
    side: 'right',
    text: '',
  });
  const button = widget.addStatusBarItem({
    id: 'refetch-bars',
    label: '用目前最好的來源，把這一檔的日 K 整份重抓',
    onClick: (item) => void refetch(item),
    side: 'right',
    text: '重新抓取',
  })?.element;

  const showButton = (): void => {
    button?.toggleAttribute('hidden', market !== 'tw' || widget.getTimeframe() !== '1d');
  };
  const showSource = (shown: ChartSource): void => {
    if (shown.symbol !== chart.getSymbol() || shown.timeframe !== widget.getTimeframe()) {
      return;
    }
    name?.setText(`來源：${SOURCE_NAMES[shown.source]}`);
    showButton();
    if (shown.isLimited || shown.isStandIn) {
      const reason = shown.reason ?? 'FinMind 已達額度上限';
      tell('source', `${reason}，${shown.isStandIn ? '暫時使用 Yahoo' : '先顯示已存的資料'}`);
    }
    if (shown.isAwaitingAdjustment) {
      tell(shown.symbol, '還原日 K 尚未完成重算，請按重新抓取或更換來源');
    }
  };

  feed.followSource(showSource);
  followInstrument(chart, feed, symbol, (instrument) => {
    ({ market } = instrument);
    showButton();
  });
};
