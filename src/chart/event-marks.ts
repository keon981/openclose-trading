import type { ChartWidget } from '@tradecanvas/chart/widget';
import { fetch } from 'void/client';
import { unwrap } from '../rpc/envelope.ts';
import type { MarketFeed } from './data-feed.ts';
import { describeUpcoming, toChartMark } from './event-texts.ts';
import { followInstrument } from './follow-instrument.ts';

/**
 * Marks the dividends, splits and earnings reports of the symbol on its bars. What is still to come
 * has no bar, so the status bar names it.
 */
export const syncEvents = (widget: ChartWidget, feed: MarketFeed, symbol: string): void => {
  const chart = widget.getChart();
  const upcoming = widget.addStatusBarItem({
    id: 'upcoming-events',
    label: '下一次除權息與財報日',
    side: 'left',
    text: '',
  });

  followInstrument(chart, feed, symbol, async (instrument) => {
    chart.clearMarks();
    upcoming?.setText('');
    const events = unwrap(await fetch('/api/list-events', { query: { symbol: instrument.id } }));
    if (chart.getSymbol() === instrument.id) {
      const now = Date.now();
      const past = events.filter(({ time }) => time <= now);
      chart.setMarks(past.map((event) => toChartMark(event, instrument)));
      upcoming?.setText(describeUpcoming(events, instrument, now));
    }
  });
};
