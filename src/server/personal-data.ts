import { db, desc, eq } from 'void/db';
import { chartNote, layout, screen } from '../../db/schema.ts';
import type { Screen } from '../market/screening.ts';
import type { ChartNotes, StoredLayout, StoredLayoutSummary } from '../rpc/personal-data.ts';

/** The chart takes a missing field for unset, and rejects null. */
const dropNulls = <T extends object>(row: T): { [K in keyof T]: Exclude<T[K], null> } =>
  Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null)) as {
    [K in keyof T]: Exclude<T[K], null>;
  };

export const listLayouts = async (): Promise<StoredLayoutSummary[]> => {
  const { id, kind, name, symbol, timeframe, updatedAt } = layout;
  const rows = await db
    .select({ id, kind, name, symbol, timeframe, updatedAt })
    .from(layout)
    .orderBy(desc(updatedAt));
  return rows.map(dropNulls);
};

export const loadLayout = async (id: string): Promise<StoredLayout | null> => {
  const [row] = await db.select().from(layout).where(eq(layout.id, id));
  return row ? dropNulls(row) : null;
};

export const saveLayout = async (saved: StoredLayout): Promise<void> => {
  await db.insert(layout).values(saved).onConflictDoUpdate({ set: saved, target: layout.id });
};

export const removeLayout = async (id: string): Promise<void> => {
  await db.delete(layout).where(eq(layout.id, id));
};

export const loadChartNotes = async (symbol: string): Promise<ChartNotes> => {
  const [row] = await db.select().from(chartNote).where(eq(chartNote.symbol, symbol));
  return { alerts: row?.alerts ?? [], drawings: row?.drawings ?? [] };
};

export const saveChartNotes = async (symbol: string, notes: ChartNotes): Promise<void> => {
  await db
    .insert(chartNote)
    .values({ symbol, ...notes })
    .onConflictDoUpdate({ set: notes, target: chartNote.symbol });
};

export const listScreens = (): Promise<Screen[]> => db.select().from(screen).orderBy(screen.name);

export const saveScreen = async (saved: Screen): Promise<void> => {
  await db.insert(screen).values(saved).onConflictDoUpdate({ set: saved, target: screen.id });
};

export const removeScreen = async (id: string): Promise<void> => {
  await db.delete(screen).where(eq(screen.id, id));
};
