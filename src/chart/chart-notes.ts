import { z } from 'zod';
import type { ChartNotes } from '../rpc/personal-data.ts';

const indicatorSchema = z.object({
  id: z.string(),
  instanceId: z.string(),
  params: z.record(z.string(), z.unknown()),
});
const alertSchema = z.looseObject({
  channel: z.string().default('price'),
  target: z.string().optional(),
});
const drawingSchema = z.looseObject({ paneId: z.string().optional() });
const notesSchema = z.object({
  alerts: z.array(alertSchema).default([]),
  drawings: z.array(drawingSchema).default([]),
});
const stateSchema = notesSchema.loose().extend({
  indicators: z.array(indicatorSchema.loose()).default([]),
});

type SavedAlert = z.infer<typeof alertSchema>;
type SavedIndicator = z.infer<typeof indicatorSchema>;
type SavedDrawing = z.infer<typeof drawingSchema>;
type SavedNotes = z.infer<typeof notesSchema>;
type Rename = (indicator: string) => string | undefined;

const PRICE_CHANNEL = 'price';

/**
 * An indicator gets a new instance id every time the chart loads it, so notes name the one an
 * alert or a drawing sits on by what it is instead.
 */
const describeIndicator = ({ id, params }: SavedIndicator): string =>
  `${id}${JSON.stringify(params)}`;

/** The indicator a note names, or, when its inputs were changed since, the only one of its kind. */
const findIndicator = (indicators: SavedIndicator[], name: string): string | undefined => {
  const alike = indicators.filter(({ id }) => name.startsWith(`${id}{`));
  const exact = alike.find((item) => describeIndicator(item) === name);
  return (exact ?? (alike.length === 1 ? alike[0] : undefined))?.instanceId;
};

const renameChannel = (channel: string, rename: Rename): string | undefined => {
  if (channel === PRICE_CHANNEL) {
    return channel;
  }
  const separator = channel.lastIndexOf(':');
  const indicator = rename(channel.slice(0, separator));
  return indicator && `${indicator}${channel.slice(separator)}`;
};

const renameAlert = (alert: SavedAlert, rename: Rename): SavedAlert[] => {
  const channel = renameChannel(alert.channel, rename);
  const target = alert.target === undefined ? PRICE_CHANNEL : renameChannel(alert.target, rename);
  if (!channel || !target) {
    return [];
  }
  return [{ ...alert, channel, ...(alert.target === undefined ? {} : { target }) }];
};

const renameDrawing = (drawing: SavedDrawing, rename: Rename): SavedDrawing[] => {
  if (drawing.paneId === undefined) {
    return [drawing];
  }
  const paneId = rename(drawing.paneId);
  return paneId ? [{ ...drawing, paneId }] : [];
};

/** The same notes with every indicator renamed; what sits on an indicator without a name goes. */
const renameIndicators = ({ alerts, drawings }: SavedNotes, rename: Rename): SavedNotes => ({
  alerts: alerts.flatMap((alert) => renameAlert(alert, rename)),
  drawings: drawings.flatMap((drawing) => renameDrawing(drawing, rename)),
});

/** The drawings and alerts in a chart's saved state, in a form that outlives the page. */
export const readNotes = (state: unknown): ChartNotes => {
  const saved = stateSchema.parse(state);
  const names = new Map(saved.indicators.map((item) => [item.instanceId, describeIndicator(item)]));
  return renameIndicators(saved, (instanceId) => names.get(instanceId));
};

/** A chart's saved state with `notes` in place of its drawings and alerts. */
export const writeNotes = (state: unknown, notes: ChartNotes): Record<string, unknown> => {
  const saved = stateSchema.parse(state);
  return {
    ...saved,
    ...renameIndicators(notesSchema.parse(notes), (name) => findIndicator(saved.indicators, name)),
  };
};
