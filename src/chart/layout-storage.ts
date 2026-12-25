import type { LayoutStorage } from '@tradecanvas/chart/widget';
import { fetch } from 'void/client';
import { unwrap } from '../rpc/envelope.ts';
import type { ChartNotes, StoredLayoutSummary } from '../rpc/personal-data.ts';
import { writeNotes } from './chart-notes.ts';

const NO_NOTES: ChartNotes = { alerts: [], drawings: [] };

export const fetchLayouts = async (): Promise<StoredLayoutSummary[]> =>
  unwrap(await fetch('/api/list-layouts'));

export const fetchNotes = async (symbol: string): Promise<ChartNotes> =>
  unwrap(await fetch('/api/load-chart-notes', { query: { symbol } }));

export const saveNotes = async (symbol: string, notes: ChartNotes): Promise<void> => {
  unwrap(await fetch('/api/save-chart-notes', { body: { notes, symbol }, method: 'POST' }));
};

const replaceNotes = (content: string, notes: ChartNotes): string => {
  const layout: { chart: object | null } = JSON.parse(content);
  return JSON.stringify({ ...layout, chart: layout.chart && writeNotes(layout.chart, notes) });
};

/** Layouts on the server. Drawings and alerts belong to a symbol, so a layout is kept without them. */
export const layoutStorage: LayoutStorage = {
  list: fetchLayouts,
  async load(id) {
    const layout = unwrap(await fetch('/api/load-layout', { query: { id } }));
    if (!layout?.symbol) {
      return layout;
    }
    return { ...layout, content: replaceNotes(layout.content, await fetchNotes(layout.symbol)) };
  },
  async remove(id) {
    unwrap(await fetch('/api/remove-layout', { body: { id }, method: 'POST' }));
  },
  async save(layout) {
    const content = replaceNotes(layout.content, NO_NOTES);
    unwrap(await fetch('/api/save-layout', { body: { ...layout, content }, method: 'POST' }));
  },
};
