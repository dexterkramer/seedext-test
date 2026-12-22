import { z } from 'zod';

const instant = z.iso.datetime({ offset: true });
const iso = z.iso.date();

// Only this boundary deals with instants. Without an IANA zone the caller must
// supply the original offset-bearing timestamp, not a UTC conversion from storage.
export function meetingDay(start: string, timeZone?: string) {
  if (!instant.safeParse(start).success || !Number.isFinite(Date.parse(start))) return null;
  if (timeZone === undefined) return start.slice(0, 10);
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(start));
    const part = (type: string) => parts.find((p) => p.type === type)?.value;
    const value = [part('year'), part('month'), part('day')].join('-');
    return iso.safeParse(value).data ?? null;
  } catch {
    return null;
  }
}

// UTC midnight represents a calendar label here. No elapsed-hour arithmetic on the meeting.
const midnight = (day: string) => new Date(day + 'T00:00:00Z');
export const weekday = (day: string) => midnight(day).getUTCDay();
export function shift(day: string, days: number) {
  const date = midnight(day);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().split('T')[0]!;
}
export function monthStart(day: string, offset: number) {
  const date = midnight(day);
  date.setUTCMonth(date.getUTCMonth() + offset, 1);
  return date.toISOString().split('T')[0]!;
}
export function calendarDate(month: string, day: number) {
  return iso.safeParse(month + '-' + String(day).padStart(2, '0')).data;
}
