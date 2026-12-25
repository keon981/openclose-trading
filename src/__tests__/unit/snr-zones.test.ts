import { describe, expect, it } from 'vite-plus/test';
import {
  analyzeZones,
  getEvidence,
  isWithin,
  RESISTANCE,
  SUPPORT,
  type Side,
  type Zone,
  type ZoneAnalysis,
  type ZoneSettings,
} from '../../chart/snr-zones.ts';
import type { Bar } from '../../market/types.ts';
import { BTC_PERP_30M } from '../__mocks__/btc-perp-30m.ts';

const SETTINGS: ZoneSettings = {
  breakoutSnr: 0.55,
  congestionWindow: 20,
  isFlipEnabled: true,
  majorLength: 10,
  mergeTolerance: 0.8,
  minorLength: 5,
  snrPeriod: 14,
  swingSnr: 0.7,
  tnrSmoothing: 3,
  zoneHalfWidth: 0.35,
};
const TICK = 0.1;

const findNearest = ({ zones }: ZoneAnalysis, side: Side, price: number): Zone | undefined =>
  zones
    .filter((zone) => zone.side === side)
    .sort((a, b) => Math.abs(a.mid - price) - Math.abs(b.mid - price))
    .at(0);

/** Bars that run in a straight line from each price to the next. */
const toBars = (prices: readonly number[]): Bar[] =>
  prices.slice(1).map((close, index) => {
    const open = prices[index];
    return {
      close,
      high: Math.max(open, close) + 0.2,
      low: Math.min(open, close) - 0.2,
      open,
      time: index * 60_000,
      volume: 100,
    };
  });

/** Prices that go through the corners, one step a bar. */
const walk = (corners: readonly number[]): number[] =>
  corners.slice(1).reduce<number[]>(
    (path, corner) => {
      const from = path[path.length - 1];
      const steps = Math.abs(corner - from);
      const way = Math.sign(corner - from);
      return [...path, ...Array.from({ length: steps }, (_, step) => from + way * (step + 1))];
    },
    [corners[0]],
  );

describe('analyzeZones', () => {
  it("should find what the author's published chart shows", () => {
    const bars = BTC_PERP_30M;
    const close = bars[bars.length - 1].close;
    const analysis = analyzeZones(bars, bars.length - 1, SETTINGS, TICK);
    const resistance = findNearest(analysis, RESISTANCE, close);
    const support = findNearest(analysis, SUPPORT, close);

    expect(resistance?.mid).toBeCloseTo(46556.4, 1);
    expect(resistance && isWithin(resistance, close)).toBe(true);
    expect(support?.mid).toBeCloseTo(46067.7, 1);
    expect(support).toMatchObject({ isConfluent: true, touches: 7 });
    expect([resistance, support].map((zone) => zone && getEvidence(zone) >= 13)).toEqual([
      true,
      true,
    ]);
    expect(analysis.congestion).toMatchObject({ high: 46649.9, low: 46112.6 });
    expect(analysis.zones.filter((zone) => zone.isConfluent)).toHaveLength(2);
    expect(analysis.snr).toBeCloseTo(0.23, 2);
    expect(analysis.tnr).toBeCloseTo(0.23, 2);
    expect(analysis.isTnrRising).toBe(false);
    expect(analysis.swing).toMatchObject({ isUp: true });
    expect(analysis.swing?.snr).toBeCloseTo(0.88, 2);
  });

  it('should turn a resistance into a support once a close is above it', () => {
    const bars = toBars(walk([100, 120, 105, 135]));
    const { signals, zones } = analyzeZones(bars, bars.length, SETTINGS, TICK);
    const flipped = zones.find((zone) => zone.isFlipped);
    // The turn counts once for each pivot length, then come the touch and the break.
    expect(flipped).toMatchObject({ side: SUPPORT, touches: 4 });
    expect(flipped?.mid).toBeCloseTo(120.2, 5);
    expect(signals.filter((onBar) => onBar.has('flipToSupport'))).toHaveLength(1);
  });

  it('should drop a broken zone when flips are off', () => {
    const bars = toBars(walk([100, 120, 105, 135]));
    const settings = { ...SETTINGS, isFlipEnabled: false };
    const { signals, zones } = analyzeZones(bars, bars.length, settings, TICK);
    expect(zones.some((zone) => zone.side === RESISTANCE)).toBe(false);
    expect(signals.some((onBar) => onBar.has('flipToSupport'))).toBe(false);
  });

  it('should not move anything while the last bar forms', () => {
    const forming = BTC_PERP_30M.with(-1, {
      ...BTC_PERP_30M[BTC_PERP_30M.length - 1],
      close: 60000,
      high: 60000,
    });
    const closedCount = forming.length - 1;
    const before = analyzeZones(BTC_PERP_30M, closedCount, SETTINGS, TICK);
    const after = analyzeZones(forming, closedCount, SETTINGS, TICK);
    expect(after.zones).toEqual(before.zones);
    expect(after.signals).toEqual(before.signals);
  });

  it('should never repaint: more bars leave the signals before them alone', () => {
    const early = analyzeZones(BTC_PERP_30M.slice(0, 200), 200, SETTINGS, TICK);
    const late = analyzeZones(BTC_PERP_30M, BTC_PERP_30M.length, SETTINGS, TICK);
    expect(late.signals.slice(0, 200)).toEqual(early.signals);
  });

  it('should find nothing where the price does not move', () => {
    const bars = toBars(Array.from({ length: 60 }, () => 50));
    const { signals, snr, swing, tnr, zones } = analyzeZones(bars, bars.length, SETTINGS, TICK);
    expect(zones).toEqual([]);
    expect(swing).toBeNull();
    expect([snr, tnr]).toEqual([0, 0]);
    expect(signals.every((onBar) => onBar.size === 0)).toBe(true);
  });

  it('should bear a history of one bar', () => {
    const analysis = analyzeZones(toBars([50, 51]), 1, SETTINGS, TICK);
    expect(analysis.zones).toEqual([]);
    expect(analysis.congestion).toBeNull();
    expect(analysis.atr).toBeGreaterThan(0);
  });
});
