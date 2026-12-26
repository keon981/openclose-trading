import type { ChartWidget } from '@tradecanvas/chart/widget';
import { paysDividends } from '../market/dividends.ts';
import { isIntraday } from '../market/bars.ts';
import type { Instrument } from '../market/types.ts';
import type { MarketFeed } from './data-feed.ts';
import { followInstrument } from './follow-instrument.ts';

const ADJUSTED_KEY = 'market-watch:adjusted';

/** Whether the charts take dividends out of older prices. */
export const isAdjusted = (): boolean => localStorage.getItem(ADJUSTED_KEY) === 'true';

/** Whether bars can be adjusted: those of a Taiwan stock cannot within the day. */
export const canAdjust = (
  instrument: Pick<Instrument, 'market' | 'type'>,
  timeframe: string,
): boolean => paysDividends(instrument) && !(instrument.market === 'tw' && isIntraday(timeframe));

/** Puts the switch for it on the status bar, where TradingView has its own. */
export const addAdjustmentSwitch = (
  widget: ChartWidget,
  feed: MarketFeed,
  symbol: string,
): void => {
  const button = widget.addStatusBarItem({
    id: 'adjusted',
    label: '還原權值：把除權息的缺口從舊股價扣掉',
    onClick: () => {
      localStorage.setItem(ADJUSTED_KEY, String(!isAdjusted()));
      showState();
      void widget.setTimeframe(widget.getTimeframe());
    },
    side: 'right',
    text: '還原',
  })?.element;
  const showState = (): void => {
    button?.setAttribute('aria-pressed', String(isAdjusted()));
  };

  let shown: Instrument | undefined;
  const showButton = (): void => {
    button?.toggleAttribute('hidden', !shown || !canAdjust(shown, widget.getTimeframe()));
  };

  showState();
  feed.followSource(showButton);
  followInstrument(widget.getChart(), feed, symbol, (instrument) => {
    shown = instrument;
    showButton();
  });
};
