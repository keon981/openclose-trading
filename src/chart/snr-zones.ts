/*
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of
 * the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Ported to TypeScript from the Pine Script "Adaptive SNR & S/R Pro [W.AIgo]", © win1081402:
 * https://tw.tradingview.com/script/CHcexwWm/
 */
import { ta, type OHLCBar } from '@tradecanvas/chart';

export const RESISTANCE = 1;
export const SUPPORT = -1;

export type Side = typeof RESISTANCE | typeof SUPPORT;

export type Signal =
  | 'breakDown'
  | 'breakUp'
  | 'confluentBreakDown'
  | 'confluentBreakUp'
  | 'confluentHold'
  | 'confluentReject'
  | 'flipToResistance'
  | 'flipToSupport'
  | 'hold'
  | 'reject';

/** Widths and tolerances are in multiples of the ATR, lengths in bars. */
export interface ZoneSettings {
  breakoutSnr: number;
  congestionWindow: number;
  isFlipEnabled: boolean;
  majorLength: number;
  mergeTolerance: number;
  minorLength: number;
  snrPeriod: number;
  swingSnr: number;
  tnrSmoothing: number;
  zoneHalfWidth: number;
}

/** A band of support or resistance around one or more pivots. */
export interface Zone {
  bornBar: number;
  halfWidth: number;
  /** Whether the price range most of the recent bars share reaches it. */
  isConfluent: boolean;
  /** Whether it was broken once and has changed sides since. */
  isFlipped: boolean;
  isInside: boolean;
  isMajor: boolean;
  lastTouchBar: number;
  mid: number;
  side: Side;
  startBar: number;
  touches: number;
}

/** The bar whose range the most of the recent bars overlap. */
export interface Congestion {
  bar: number;
  high: number;
  low: number;
  overlaps: number;
}

interface Candle {
  bar: number;
  high: number;
  low: number;
}

interface Turn extends Candle {
  isTop: boolean;
}

/** A move from one turn to the next that ran straight enough for both ends to act as a defence. */
export interface Swing {
  bottom: Candle;
  isBottomActive: boolean;
  isTopActive: boolean;
  isUp: boolean;
  snr: number;
  startBar: number;
  top: Candle;
}

export interface ZoneAnalysis {
  /** The ATR the zones are measured in on the last bar. */
  atr: number;
  congestion: Congestion | null;
  isTnrRising: boolean;
  /** What happened on each closed bar. */
  signals: ReadonlySet<Signal>[];
  snr: number;
  /** The latest swing with an end the price has not closed beyond. */
  swing: Swing | null;
  tnr: number;
  zones: Zone[];
}

/** A closed bar and what the zones are measured against on it. */
interface Moment {
  atr: number;
  bar: OHLCBar;
  congestion: Congestion | null;
  index: number;
  /** Whether range, volume and efficiency are enough for a breakout to count. */
  isForceful: boolean;
}

const ATR_PERIOD = 14;
const VOLUME_PERIOD = 20;
const MAX_SWINGS = 12;
const MAX_ZONES = 40;
const SWING_BARS = { max: 160, min: 7 };
/** How far beyond a zone, in ATR, a close must be to break it, and a bar to have left it. */
const BREAK_BUFFER = 0.12;
const LEAVE_BUFFER = 0.15;
const CONFLUENCE_PADDING = 0.25;

const sumUp = (values: readonly number[]): number[] => {
  let total = 0;
  return [0, ...values.map((value) => (total += value))];
};

/** How directly a path led to where it ended: 1 is straight there, 0 is back where it began. */
const getEfficiency = (move: number, distance: number): number =>
  distance > 0 ? Math.min(1, Math.abs(move) / distance) : 0;

const getTrueRange = (bars: readonly OHLCBar[], index: number): number => {
  const { high, low } = bars[index];
  const close = bars[index - 1]?.close ?? low;
  return Math.max(high, close) - Math.min(low, close);
};

/** How strong the evidence for a zone is, from its pivots, touches, flip and confluence. */
export const getEvidence = ({ isConfluent, isFlipped, isMajor, touches }: Zone): number =>
  (isMajor ? 6 : 3) + Math.min(6, touches) * 2 + (isFlipped ? 2 : 0) + (isConfluent ? 3 : 0);

export const isWithin = ({ halfWidth, mid }: Zone, price: number): boolean =>
  Math.abs(price - mid) <= halfWidth;

/** Of equal highs or lows the last one is the pivot, as `ta.pivothigh` has it. */
const isPivot = (bars: readonly OHLCBar[], index: number, length: number, side: Side): boolean => {
  if (index < length) {
    return false;
  }
  const read = ({ high, low }: OHLCBar): number => (side === RESISTANCE ? high : -low);
  const peak = read(bars[index]);
  for (let offset = 1; offset <= length; offset += 1) {
    if (read(bars[index - offset]) > peak || read(bars[index + offset]) >= peak) {
      return false;
    }
  }
  return true;
};

/** Finds the congestion of the `length` bars up to each bar in turn. */
const createCongestionFinder = (bars: readonly OHLCBar[], length: number) => {
  /** How many of the others each of the latest bars overlaps. */
  const counts: number[] = [];
  let start = 0;

  /** Adds what `bar` overlaps to the counts, or takes it off. Returns how many that is. */
  const count = (bar: OHLCBar, step: 1 | -1): number => {
    let overlaps = 0;
    for (let offset = 0; offset < counts.length; offset += 1) {
      const other = bars[start + offset];
      if (Math.max(bar.low, other.low) < Math.min(bar.high, other.high)) {
        counts[offset] += step;
        overlaps += 1;
      }
    }
    return overlaps;
  };

  return (end: number): Congestion | null => {
    if (counts.length === length) {
      counts.shift();
      start += 1;
      count(bars[start - 1], -1);
    }
    counts.push(count(bars[end], 1));
    if (counts.length < length) {
      return null;
    }
    const overlaps = Math.max(...counts);
    const bar = start + counts.indexOf(overlaps);
    return overlaps >= length / 2
      ? { bar, high: bars[bar].high, low: bars[bar].low, overlaps }
      : null;
  };
};

const findTurn = (before: Candle, middle: Candle, after: Candle): Turn | null => {
  const isTop =
    middle.high >= Math.max(before.high, after.high) &&
    middle.high > Math.min(before.high, after.high) &&
    middle.low >= Math.min(before.low, after.low);
  const isBottom =
    middle.low <= Math.min(before.low, after.low) &&
    middle.low < Math.max(before.low, after.low) &&
    middle.high <= Math.max(before.high, after.high);
  return isTop === isBottom ? null : { ...middle, isTop };
};

const createSwingTracker = (bars: readonly OHLCBar[], minSnr: number) => {
  const bodyTotals = sumUp(bars.map(({ close, open }) => Math.abs(close - open)));
  let swings: Swing[] = [];
  let previous: Candle | null = null;
  let current: Candle | null = null;
  let isRising = true;
  let start: Turn | null = null;
  let end: Turn | null = null;

  /** Merges a bar that holds the one before, or is held by it, and returns the turn a new one ends. */
  const addCandle = (next: Candle): Turn | null => {
    if (!previous || !current) {
      previous = current;
      current = next;
      return null;
    }
    if (previous.high !== current.high) {
      isRising = previous.high < current.high;
    } else if (previous.low !== current.low) {
      isRising = previous.low < current.low;
    }
    const isHeld = next.high <= current.high && next.low >= current.low;
    if (isHeld || (next.high >= current.high && next.low <= current.low)) {
      const pick = isRising ? Math.max : Math.min;
      const isCurrentFurther = isRising ? current.high >= next.high : current.low <= next.low;
      current = {
        bar: isCurrentFurther ? current.bar : next.bar,
        high: pick(current.high, next.high),
        low: pick(current.low, next.low),
      };
      return null;
    }
    const turn = findTurn(previous, current, next);
    previous = current;
    current = next;
    return turn;
  };

  /** Keeps the last two turns, a further one in place of the last of its kind. */
  const addTurn = (turn: Turn): boolean => {
    if (end?.isTop !== turn.isTop) {
      start = end;
    } else if (turn.isTop ? turn.high <= end.high : turn.low >= end.low) {
      return false;
    }
    end = turn;
    return true;
  };

  const addSwing = (from: Turn, to: Turn): void => {
    const length = to.bar - from.bar + 1;
    const snr = getEfficiency(
      bars[to.bar].close - bars[from.bar].open,
      bodyTotals[to.bar + 1] - bodyTotals[from.bar],
    );
    if (length < SWING_BARS.min || length > SWING_BARS.max || snr < minSnr) {
      return;
    }
    const isUp = to.isTop;
    const last = swings.at(-1);
    const isLonger = last?.startBar === from.bar && last.isUp === isUp;
    const swing: Swing = {
      bottom: isUp ? from : to,
      isBottomActive: !(isLonger && isUp) || last.isBottomActive,
      isTopActive: !(isLonger && !isUp) || last.isTopActive,
      isUp,
      snr,
      startBar: from.bar,
      top: isUp ? to : from,
    };
    swings = [...(isLonger ? swings.slice(0, -1) : swings), swing].slice(-MAX_SWINGS);
  };

  return {
    follow({ atr, bar, index }: Moment): void {
      const turn = addCandle({ bar: index, high: bar.high, low: bar.low });
      if (turn && addTurn(turn) && start && end) {
        addSwing(start, end);
      }
      for (const swing of swings) {
        swing.isTopActive &&= bar.close <= swing.top.high + atr * BREAK_BUFFER;
        swing.isBottomActive &&= bar.close >= swing.bottom.low - atr * BREAK_BUFFER;
      }
      swings = swings.filter((swing) => swing.isTopActive || swing.isBottomActive);
    },
    getLatest: (): Swing | null => swings.at(-1) ?? null,
  };
};

const createZonePool = (settings: ZoneSettings, minTick: number) => {
  let zones: Zone[] = [];

  /** Drops the zone with the least evidence for its distance; one the price is in is kept. */
  const makeRoom = ({ atr, bar }: Moment): void => {
    if (zones.length < MAX_ZONES) {
      return;
    }
    const getWorth = (zone: Zone): number =>
      getEvidence(zone) - (Math.abs(zone.mid - bar.close) / Math.max(atr, minTick)) * 0.65;
    const candidates = zones.filter((zone) => !zone.isInside);
    const least = Math.min(...candidates.map(getWorth));
    const dropped = candidates.find((zone) => getWorth(zone) === least) ?? zones[0];
    zones = zones.filter((zone) => zone !== dropped);
  };

  const register = (
    {
      index: pivotBar,
      isMajor,
      price,
      side,
    }: Pick<Zone, 'isMajor' | 'side'> & {
      index: number;
      price: number;
    },
    moment: Moment,
  ): void => {
    const { atr, bar, index } = moment;
    const halfWidth = atr * settings.zoneHalfWidth * (isMajor ? 1.15 : 0.9);
    // The price may have closed beyond the pivot before it was confirmed.
    const isBroken = side * (bar.close - price) > halfWidth + atr * BREAK_BUFFER;
    if (isBroken && !settings.isFlipEnabled) {
      return;
    }
    const actualSide = isBroken ? (-side as Side) : side;
    const known = zones.findLast(
      (zone) =>
        zone.side === actualSide && Math.abs(zone.mid - price) <= atr * settings.mergeTolerance,
    );
    if (known) {
      known.mid = (known.mid * known.touches + price) / (known.touches + 1);
      known.halfWidth = Math.min(halfWidth * 1.55, Math.max(known.halfWidth, halfWidth));
      known.isMajor ||= isMajor;
      known.touches += 1;
      known.lastTouchBar = index;
      return;
    }
    makeRoom(moment);
    zones.push({
      bornBar: index,
      halfWidth,
      isConfluent: false,
      isFlipped: isBroken,
      isInside: Math.abs(bar.close - price) <= halfWidth,
      isMajor,
      lastTouchBar: index,
      mid: price,
      side: actualSide,
      startBar: pivotBar,
      touches: 1,
    });
  };

  /** Marks what a closed bar did to a zone. Returns whether the zone is still in use. */
  const test = (zone: Zone, moment: Moment, signals: Set<Signal>): boolean => {
    const { atr, bar, congestion, index, isForceful } = moment;
    const reach = zone.halfWidth + atr * CONFLUENCE_PADDING;
    zone.isConfluent =
      congestion !== null &&
      Math.max(zone.mid - reach, congestion.low) <= Math.min(zone.mid + reach, congestion.high);
    if (index <= zone.bornBar) {
      return true;
    }

    // Seen from the side of a resistance: for a support, all prices are upside down.
    const { side } = zone;
    const isResistance = side === RESISTANCE;
    const open = side * bar.open;
    const close = side * bar.close;
    const extreme = side * (isResistance ? bar.high : bar.low);
    const near = side * zone.mid - zone.halfWidth;
    const far = side * zone.mid + zone.halfWidth;
    const body = Math.abs(close - open);

    if (close > far + atr * BREAK_BUFFER) {
      if (isForceful && close > open && (close - Math.max(open, far)) / body >= 0.45) {
        signals.add(isResistance ? 'breakUp' : 'breakDown');
        if (zone.isConfluent) {
          signals.add(isResistance ? 'confluentBreakUp' : 'confluentBreakDown');
        }
      }
      if (!settings.isFlipEnabled || zone.isFlipped) {
        return false;
      }
      signals.add(isResistance ? 'flipToSupport' : 'flipToResistance');
      zone.side = -side as Side;
      zone.isFlipped = true;
      zone.isInside = false;
      zone.lastTouchBar = index;
      zone.touches += 1;
      return true;
    }

    if (extreme >= near && close <= far && !zone.isInside) {
      zone.isInside = true;
      // A pivot merged into the zone on this bar has been counted already.
      if (zone.lastTouchBar < index) {
        zone.lastTouchBar = index;
        zone.touches += 1;
      }
      if (close < open || extreme - Math.max(open, close) > body * 0.85) {
        signals.add(isResistance ? 'reject' : 'hold');
        if (zone.isConfluent) {
          signals.add(isResistance ? 'confluentReject' : 'confluentHold');
        }
      }
    } else if (extreme < near - atr * LEAVE_BUFFER) {
      zone.isInside = false;
    }
    return true;
  };

  return {
    evaluate(moment: Moment): Set<Signal> {
      const signals = new Set<Signal>();
      zones = zones.filter((zone) => test(zone, moment, signals));
      return signals;
    },
    getAll: (): Zone[] => zones,
    register,
  };
};

/**
 * Follows the support and resistance zones over the bars. Only the first `closedCount` bars change
 * them, so nothing already marked moves while the last bar forms.
 */
export const analyzeZones = (
  bars: readonly OHLCBar[],
  closedCount: number,
  settings: ZoneSettings,
  minTick: number,
): ZoneAnalysis => {
  const { breakoutSnr, congestionWindow, majorLength, minorLength, snrPeriod } = settings;
  const last = bars.length - 1;
  const atrs = ta.rma(
    bars.map((_, index) => getTrueRange(bars, index)),
    ATR_PERIOD,
  );
  const volumes = bars.map(({ volume }) => volume ?? 0);
  const usualVolumes = ta.sma(volumes, VOLUME_PERIOD);
  const bodyTotals = sumUp(bars.map(({ close, open }) => Math.abs(close - open)));
  const stepTotals = sumUp(
    bars.map(({ close }, index) => Math.abs(close - (bars[index - 1]?.close ?? close))),
  );
  const snrs = bars.map(({ close }, index) => {
    const from = index - snrPeriod + 1;
    return from < 0
      ? 0
      : getEfficiency(close - bars[from].open, bodyTotals[index + 1] - bodyTotals[from]);
  });
  const tnrs = bars.map(({ close }, index) => {
    const from = index - snrPeriod;
    return from < 0
      ? 0
      : getEfficiency(close - bars[from].close, stepTotals[index + 1] - stepTotals[from + 1]);
  });
  const smoothTnrs = ta.sma(tnrs, settings.tnrSmoothing);

  /** The bar before's ATR, so that a bar does not widen the zones it is held against. */
  const getAtr = (index: number): number => {
    const { high, low } = bars[index];
    return atrs[index - 1] || atrs[index] || Math.max(high - low, minTick * 10);
  };
  const isTnrRising = (index: number): boolean => tnrs[index] > (smoothTnrs[index] ?? Infinity);
  const isForceful = (index: number, atr: number): boolean =>
    getTrueRange(bars, index) >= atr * 0.85 &&
    // An index has no volume, and its average is then 0.
    volumes[index] >= (usualVolumes[index] ?? 0) * 0.9 &&
    (snrs[index] >= breakoutSnr || (snrs[index] >= breakoutSnr * 0.75 && isTnrRising(index)));

  const swings = createSwingTracker(bars, settings.swingSnr);
  const pool = createZonePool(settings, minTick);
  const pivotLengths = [
    ...new Set([Math.max(majorLength, minorLength), Math.min(majorLength, minorLength)]),
  ];
  const findCongestion = createCongestionFinder(bars, congestionWindow);
  let congestion: Congestion | null = null;

  const signals = bars.slice(0, closedCount).map((bar, index) => {
    const atr = getAtr(index);
    congestion = findCongestion(index);
    const moment = { atr, bar, congestion, index, isForceful: isForceful(index, atr) };
    swings.follow(moment);
    pivotLengths.forEach((length, order) => {
      const pivot = index - length;
      for (const side of [RESISTANCE, SUPPORT] as const) {
        if (isPivot(bars, pivot, length, side)) {
          const price = side === RESISTANCE ? bars[pivot].high : bars[pivot].low;
          pool.register({ index: pivot, isMajor: order === 0, price, side }, moment);
        }
      }
    });
    return pool.evaluate(moment);
  });

  return {
    atr: getAtr(last),
    congestion,
    isTnrRising: isTnrRising(last),
    signals,
    snr: snrs[last],
    swing: swings.getLatest(),
    tnr: tnrs[last],
    zones: pool.getAll(),
  };
};
