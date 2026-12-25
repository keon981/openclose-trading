import { z } from 'zod';

const summaryFields = {
  id: z.string().min(1),
  kind: z.string().optional(),
  name: z.string().min(1),
  symbol: z.string().optional(),
  timeframe: z.string().optional(),
  updatedAt: z.number().int(),
};

export const storedLayoutSchema = z.object({ ...summaryFields, content: z.string() });

/** What the chart draws on one symbol, as the chart itself writes it. */
export const chartNotesSchema = z.object({
  alerts: z.array(z.unknown()),
  drawings: z.array(z.unknown()),
});

export type StoredLayout = z.infer<typeof storedLayoutSchema>;
export type StoredLayoutSummary = Omit<StoredLayout, 'content'>;
export type ChartNotes = z.infer<typeof chartNotesSchema>;
