import { readFuturesSource } from './taiwan-futures.ts';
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

/** `sourceSymbol` only matters to Taiwan's futures, some of which are of the day session alone. */
type TradedInstrument = Partial<Pick<Instrument, 'sourceSymbol'>> &
  Pick<Instrument, 'market' | 'timeZone'>;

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

/** The regular trading sessions in the instrument's time zone; none when it trades around the clock. */
export const getTradingHours = ({
  market,
  sourceSymbol = '',
  timeZone,
}: TradedInstrument): TradingHours[] => {
  switch (market) {
    case 'crypto':
      return [];
    case 'futures':
      return [{ days: [0, 1, 2, 3, 4], end: '17:00', start: '18:00' }];
    case 'taifex': {
      const day = { days: MONDAY_TO_FRIDAY, end: '13:45', start: '08:45' };
      const night = { days: MONDAY_TO_FRIDAY, end: '05:00', start: '15:00' };
      return readFuturesSource({ sourceSymbol }).isDaySession ? [day] : [day, night];
    }
    case 'tw':
      return [{ days: MONDAY_TO_FRIDAY, end: '13:30', start: '09:00' }];
    case 'us':
      return timeZone === 'America/Chicago'
        ? [{ days: MONDAY_TO_FRIDAY, end: '15:15', start: '08:30' }]
        : [{ days: MONDAY_TO_FRIDAY, end: '16:00', start: '09:30' }];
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

export const isInSession = (instrument: TradedInstrument, time: number): boolean => {
  const sessions = getTradingHours(instrument);
  if (sessions.length === 0) {
    return true;
  }
  const { day, minutes } = getLocalClock(time, instrument.timeZone);
  return sessions.some((session) => {
    const start = toMinutes(session.start);
    const end = toMinutes(session.end);
    if (start < end) {
      return session.days.includes(day) && minutes >= start && minutes < end;
    }
    const openedToday = session.days.includes(day) && minutes >= start;
    const openedYesterday = session.days.includes((day + 6) % 7) && minutes < end;
    return openedToday || openedYesterday;
  });
};

/** Whether new prices may still arrive: the market is open, or its delayed prices are catching up. */
export const expectsPrices = (
  instrument: Pick<Instrument, 'delayMinutes'> & TradedInstrument,
  now: number,
): boolean => {
  const lag = instrument.delayMinutes + SETTLE_MINUTES;
  return isInSession(instrument, now) || isInSession(instrument, now - lag * MINUTE);
};

/** How many minutes a market trades on a day it opens. */
export const getMinutesPerDay = (instrument: TradedInstrument): number => {
  const sessions = getTradingHours(instrument);
  if (sessions.length === 0) {
    return DAY_MINUTES;
  }
  const lengths = sessions.map(({ end, start }) => toMinutes(end) - toMinutes(start));
  return lengths.reduce((sum, length) => sum + (length > 0 ? length : length + DAY_MINUTES), 0);
};

/** Making one takes 50 times as long as using it, and a long chart asks for the date of every bar. */
const dateFormats = new Map<string, Intl.DateTimeFormat>();

const getDateFormat = (timeZone: string): Intl.DateTimeFormat => {
  const format = dateFormats.get(timeZone) ?? new Intl.DateTimeFormat('en-CA', { timeZone });
  dateFormats.set(timeZone, format);
  return format;
};

/** The date of the trading day a moment belongs to, as 00:00 UTC of that date. */
export const getTradingDate = (time: number, { timeZone, type }: TradingCalendar): number => {
  const [year, month, day] = getDateFormat(timeZone)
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
