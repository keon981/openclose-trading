import { describe, expect, it } from 'vite-plus/test';
import { readNotes, writeNotes } from '../../chart/chart-notes.ts';

const RSI = { id: 'rsi', instanceId: 'rsi_1', params: { period: 14 } };
const PRICE_ALERT = { channel: 'price', id: 'a1', price: 100 };
const RSI_ALERT = { channel: 'rsi_1:value', id: 'a2', price: 70 };
const TREND_LINE = { id: 'd1', type: 'trendLine' };
const RSI_LINE = { id: 'd2', paneId: 'rsi_1', type: 'horizontalLine' };

describe('readNotes', () => {
  it('should name an indicator by what it is instead of its instance', () => {
    const { alerts, drawings } = readNotes({
      alerts: [PRICE_ALERT, RSI_ALERT],
      drawings: [TREND_LINE, RSI_LINE],
      indicators: [RSI],
    });
    expect(alerts).toEqual([PRICE_ALERT, { ...RSI_ALERT, channel: 'rsi{"period":14}:value' }]);
    expect(drawings).toEqual([TREND_LINE, { ...RSI_LINE, paneId: 'rsi{"period":14}' }]);
  });

  it('should drop what sits on an indicator that is gone', () => {
    const state = { alerts: [RSI_ALERT], drawings: [RSI_LINE], indicators: [] };
    expect(readNotes(state)).toEqual({ alerts: [], drawings: [] });
  });

  it('should read a chart without any notes', () => {
    expect(readNotes({})).toEqual({ alerts: [], drawings: [] });
  });
});

describe('writeNotes', () => {
  const notes = readNotes({
    alerts: [PRICE_ALERT, RSI_ALERT],
    drawings: [TREND_LINE, RSI_LINE],
    indicators: [RSI],
  });

  it('should put the notes on the new instance of the same indicator', () => {
    const state = { indicators: [{ ...RSI, instanceId: 'rsi_9' }], theme: 'dark' };
    expect(writeNotes(state, notes)).toMatchObject({
      alerts: [PRICE_ALERT, { ...RSI_ALERT, channel: 'rsi_9:value' }],
      drawings: [TREND_LINE, { ...RSI_LINE, paneId: 'rsi_9' }],
      theme: 'dark',
    });
  });

  it('should find the only indicator of its kind after its inputs were changed', () => {
    const state = { indicators: [{ id: 'rsi', instanceId: 'rsi_9', params: { period: 21 } }] };
    expect(writeNotes(state, notes)).toMatchObject({
      alerts: [PRICE_ALERT, { ...RSI_ALERT, channel: 'rsi_9:value' }],
    });
  });

  it('should not guess between two of a kind', () => {
    const state = {
      indicators: [
        { id: 'rsi', instanceId: 'rsi_8', params: { period: 7 } },
        { id: 'rsi', instanceId: 'rsi_9', params: { period: 21 } },
      ],
    };
    expect(writeNotes(state, notes)).toMatchObject({
      alerts: [PRICE_ALERT],
      drawings: [TREND_LINE],
    });
  });

  it('should replace the notes of the symbol before', () => {
    const state = { alerts: [{ channel: 'price', id: 'old' }], drawings: [{ id: 'old' }] };
    expect(writeNotes(state, { alerts: [], drawings: [] })).toMatchObject({
      alerts: [],
      drawings: [],
    });
  });
});
