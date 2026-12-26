import type { ChartWidget } from '@tradecanvas/chart/widget';
import { paysDividends } from '../market/dividends.ts';
import { isIntraday } from '../market/bars.ts';
import type { Instrument } from '../market/types.ts';
import type { MarketFeed } from './data-feed.ts';
import { followInstrument } from './follow-instrument.ts';

const ADJUSTED_KEY = 'market-watch:adjusted';
const FUTURES_ADJUSTED_KEY = 'market-watch:futures-adjusted';

const isOn = (key: string): boolean => localStorage.getItem(key) === 'true';

/** Whether the charts take dividends out of older prices. */
export const isAdjusted = (): boolean => isOn(ADJUSTED_KEY);

/** Whether the charts of Taiwan's futures take the gaps between contracts out of older prices. */
export const isFuturesAdjusted = (): boolean => isOn(FUTURES_ADJUSTED_KEY);

/** Whether bars can be adjusted: those of a Taiwan stock cannot within the day. */
export const canAdjust = (
  instrument: Pick<Instrument, 'market' | 'type'>,
  timeframe: string,
): boolean => paysDividends(instrument) && !(instrument.market === 'tw' && isIntraday(timeframe));

interface AdjustmentSwitch {
  id: string;
  isOffered: (instrument: Instrument, timeframe: string) => boolean;
  /** Where the choice is kept. */
  key: string;
  label: string;
  text: string;
}

/** At most one of them is offered for an instrument. */
const SWITCHES: AdjustmentSwitch[] = [
  {
    id: 'adjusted',
    isOffered: canAdjust,
    key: ADJUSTED_KEY,
    label: '還原權值：把除權息的缺口從舊股價扣掉',
    text: '還原',
  },
  {
    id: 'futures-adjusted',
    isOffered: ({ market }) => market === 'taifex',
    key: FUTURES_ADJUSTED_KEY,
    label: '換月調整（B-ADJ）：以價差法消除歷史換月跳空，維持最新契約真實價格',
    text: 'B-ADJ',
  },
];

/** Puts the switches for it on the status bar, where TradingView has its own. */
export const addAdjustmentSwitch = (
  widget: ChartWidget,
  feed: MarketFeed,
  symbol: string,
): void => {
  let shown: Instrument | undefined;
  const buttons = SWITCHES.map(({ id, isOffered, key, label, text }) => {
    const button = widget.addStatusBarItem({
      id,
      label,
      onClick: () => {
        localStorage.setItem(key, String(!isOn(key)));
        showState();
        void widget.setTimeframe(widget.getTimeframe());
      },
      side: 'right',
      text,
    })?.element;
    const showState = (): void => {
      button?.setAttribute('aria-pressed', String(isOn(key)));
    };
    showState();
    return (): void => {
      button?.toggleAttribute('hidden', !shown || !isOffered(shown, widget.getTimeframe()));
    };
  });
  const showButtons = (): void => buttons.forEach((showButton) => showButton());

  feed.followSource(showButtons);
  followInstrument(widget.getChart(), feed, symbol, (instrument) => {
    shown = instrument;
    showButtons();
  });
};
