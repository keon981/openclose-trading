import type { Bar, Instrument } from './types.ts';

export interface TradingHours {
  /** The weekdays it opens on, 0 for Sunday. */
  days: number[];
  end: string;
  /** Local time; later than `end` when the session runs past midnight. */
  start: string;
}

/** What tells which day a moment is traded on. */
export interface TradingCalendar {
  timeZone: string;
  /** The instrument's type: only that of futures matters. */
  type?: string;
}

interface NewestBarContext {
  calendar: TradingCalendar;
  isMarketClosed: boolean;
  now?: number;
  timeframe?: string;
}

const MINUTE = 60_000;
const DAY_MINUTES = 24 * 60;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONDAY_TO_FRIDAY = [1, 2, 3, 4, 5];

/** A futures day starts at 18:00 the evening before the date it is named after. */
const FUTURES_DAY_SHIFT = 6 * 60 * MINUTE;

/** How long after the source's own delay its last prices may still come in. */
const SETTLE_MINUTES = 5;

/** The regular trading hours in the instrument's time zone, or null when it trades around the clock. */
export const getTradingHours = ({
  market,
  timeZone,
}: Pick<Instrument, 'market' | 'timeZone'>): TradingHours | null => {
  switch (market) {
    case 'crypto':
      return null;
    case 'futures':
      return { days: [0, 1, 2, 3, 4], end: '17:00', start: '18:00' };
    case 'tw':
      return { days: MONDAY_TO_FRIDAY, end: '13:30', start: '09:00' };
    case 'us':
      return timeZone === 'America/Chicago'
        ? { days: MONDAY_TO_FRIDAY, end: '15:15', start: '08:30' }
        : { days: MONDAY_TO_FRIDAY, end: '16:00', start: '09:30' };
  }
};

const toMinutes = (clock: string): number => {
  const [hours, minutes] = clock.split(':').map(Number);
  return hours * 60 + minutes;
};

const getLocalClock = (time: number, timeZone: string): { day: number; minutes: number } => {
  const parts = new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    hourCycle: 'h23',
    minute: '2-digit',
    timeZone,
    weekday: 'short',
  }).formatToParts(time);
  const read = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';
  return {
    day: WEEKDAYS.indexOf(read('weekday')),
    minutes: Number(read('hour')) * 60 + Number(read('minute')),
  };
};

export const isInSession = (
  instrument: Pick<Instrument, 'market' | 'timeZone'>,
  time: number,
): boolean => {
  const hours = getTradingHours(instrument);
  if (!hours) {
    return true;
  }
  const { day, minutes } = getLocalClock(time, instrument.timeZone);
  const start = toMinutes(hours.start);
  const end = toMinutes(hours.end);
  if (start < end) {
    return hours.days.includes(day) && minutes >= start && minutes < end;
  }
  const openedToday = hours.days.includes(day) && minutes >= start;
  const openedYesterday = hours.days.includes((day + 6) % 7) && minutes < end;
  return openedToday || openedYesterday;
};

/** Whether new prices may still arrive: the market is open, or its delayed prices are catching up. */
export const expectsPrices = (
  instrument: Pick<Instrument, 'delayMinutes' | 'market' | 'timeZone'>,
  now: number,
): boolean => {
  const lag = instrument.delayMinutes + SETTLE_MINUTES;
  return isInSession(instrument, now) || isInSession(instrument, now - lag * MINUTE);
};

/** How many minutes a market trades on a day it opens. */
export const getMinutesPerDay = (instrument: Pick<Instrument, 'market' | 'timeZone'>): number => {
  const hours = getTradingHours(instrument);
  if (!hours) {
    return DAY_MINUTES;
  }
  const length = toMinutes(hours.end) - toMinutes(hours.start);
  return length > 0 ? length : length + DAY_MINUTES;
};

/** The date of the trading day a moment belongs to, as 00:00 UTC of that date. */
export const getTradingDate = (time: number, { timeZone, type }: TradingCalendar): number => {
  const [year, month, day] = new Intl.DateTimeFormat('en-CA', { timeZone })
    .format(time + (type === 'futures' ? FUTURES_DAY_SHIFT : 0))
    .split('-')
    .map(Number);
  return Date.UTC(year, month - 1, day);
};

/**
 * Whether no more prices will change the newest bar: its market has closed, or has opened again
 * and the first prices, which can be late, are not in yet.
 */
export const isNewestBarComplete = (
  { time }: Pick<Bar, 'time'>,
  { calendar, isMarketClosed, now = Date.now(), timeframe }: NewestBarContext,
): boolean => {
  // The market closes for the day before a week or a month is over.
  if (timeframe === '1w' || timeframe === '1M') {
    return false;
  }
  const barDate = timeframe === '1d' ? time : getTradingDate(time, calendar);
  return isMarketClosed || barDate < getTradingDate(now, calendar);
};
