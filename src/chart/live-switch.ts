import type { ChartWidget } from '@tradecanvas/chart/widget';
import type { MarketFeed } from './data-feed.ts';
import { followInstrument } from './follow-instrument.ts';

/**
 * Puts the switch that keeps the stocks of Taiwan live on the status bar. Returns what shows
 * whether they are: the page decides, as the server may turn them down.
 */
export const addLiveSwitch = (
  widget: ChartWidget,
  feed: MarketFeed,
  symbol: string,
  onToggle: () => void,
): ((isLive: boolean) => void) => {
  const button = widget.addStatusBarItem({
    id: 'live',
    label: '台股即時報價：用富果或富邦更新圖上的商品和目前的自選股',
    onClick: onToggle,
    side: 'right',
    text: '即時',
  })?.element;
  button?.setAttribute('aria-pressed', 'false');

  let isTaiwanese = false;
  followInstrument(widget.getChart(), feed, symbol, ({ market }) => {
    isTaiwanese = market === 'tw';
  });

  return (isLive) => {
    button?.setAttribute('aria-pressed', String(isLive));
    feed.setLive(isLive);
    if (isTaiwanese) {
      // The chart learns how late its prices are as it loads.
      void widget.setTimeframe(widget.getTimeframe());
    }
  };
};
