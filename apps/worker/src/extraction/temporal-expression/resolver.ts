import { z } from 'zod';
import { calendarDate, meetingDay, monthStart, shift, weekday } from './calendar.js';

export const deadlineRuleVersion = 'date-rules-1';
export type DeadlineResolution =
  | { status: 'NONE' | 'UNRESOLVED' }
  | { status: 'EXPLICIT' | 'RESOLVED'; date: string }
  | { status: 'AMBIGUOUS'; candidates: [string, string] }
  | { status: 'INTERVAL'; start: string; end: string }
  | { status: 'IMPRECISE'; month: string; part: 'START' | 'MID' | 'END' };

function vocabulary(fr: string, en: string) {
  const result = new Map<string, number>();
  for (const words of [fr, en]) words.split(' ').forEach((word, index) => result.set(word, index));
  return result;
}
const weekdays = vocabulary(
  'dimanche lundi mardi mercredi jeudi vendredi samedi',
  'sunday monday tuesday wednesday thursday friday saturday',
);
const months = vocabulary(
  'janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre',
  'january february march april may june july august september october november december',
);
const numbers = vocabulary(
  'zero un deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze',
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen',
);
numbers.set('une', 1);
numbers.set('a', 1);
const unresolved: DeadlineResolution = { status: 'UNRESOLVED' };
const resolved = (date: string): DeadlineResolution => ({ status: 'RESOLVED', date });
const ambiguous = (a: string, b: string): DeadlineResolution => ({
  status: 'AMBIGUOUS',
  candidates: a < b ? [a, b] : [b, a],
});

function monthRange(start: string): DeadlineResolution {
  return { status: 'INTERVAL', start, end: shift(monthStart(start, 1), -1) };
}

function namedDate(text: string, anchor: string): DeadlineResolution {
  const words = text.split(' ');
  const next = words[0] === 'next';
  if (next) words.shift();
  const dow = weekdays.get(words[0]!);
  if (dow !== undefined) {
    words.shift();
    const upcoming = words[0] === 'prochain';
    if (upcoming) words.shift();
    if (words[0] === 'le' || words[0] === 'the') words.shift();
    if (!words.length) {
      const delta = (dow - weekday(anchor) + 7) % 7;
      const first = shift(anchor, delta || 7);
      if (next || upcoming) return ambiguous(first, shift(first, 7));
      return delta ? resolved(first) : ambiguous(anchor, first);
    }
    // An explicit day number can disambiguate a weekday across a month boundary.
    if (words.length === 1 && /^\d{1,2}$/.test(words[0]!)) {
      for (const offset of [0, 1]) {
        const candidate = calendarDate(monthStart(anchor, offset).slice(0, 7), Number(words[0]));
        if (candidate && candidate >= anchor && weekday(candidate) === dow)
          return resolved(candidate);
      }
      return unresolved;
    }
  } else if (next) return unresolved;

  const firstMonth = months.has(words[0]!);
  const month = months.get(words[firstMonth ? 0 : 1]!);
  const day = words[firstMonth ? 1 : 0];
  if (month === undefined || !day || !/^\d{1,2}$/.test(day) || words.length > 3) return unresolved;
  const year = words[2];
  if (year !== undefined && !/^\d{4}$/.test(year)) return unresolved;
  const suffix = '-' + String(month + 1).padStart(2, '0');
  let y = year ?? anchor.slice(0, 4);
  if (!year && y + suffix + '-' + day.padStart(2, '0') < anchor) y = String(Number(y) + 1);
  const date = calendarDate(y + suffix, Number(day));
  if (!date) return unresolved;
  if (dow !== undefined && weekday(date) !== dow) {
    const delta = (dow - weekday(date) + 7) % 7;
    return ambiguous(date, shift(date, delta > 3 ? delta - 7 : delta));
  }
  return year ? { status: 'EXPLICIT', date } : resolved(date);
}

function interpret(text: string, anchor: string): DeadlineResolution {
  if (z.iso.date().safeParse(text).success) return { status: 'EXPLICIT', date: text };
  // Neither language nor browser locale determines the order of numeric dates.
  const numeric = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (numeric) {
    const [, a, b, year] = numeric;
    const dmy = calendarDate(year + '-' + b!.padStart(2, '0'), Number(a));
    const mdy = calendarDate(year + '-' + a!.padStart(2, '0'), Number(b));
    if (dmy && mdy && dmy !== mdy) return ambiguous(dmy, mdy);
    const date = dmy ?? mdy;
    return date ? { status: 'EXPLICIT', date } : unresolved;
  }
  if (['today', "aujourd'hui"].includes(text)) return resolved(anchor);
  if (['tomorrow', 'demain'].includes(text)) return resolved(shift(anchor, 1));
  if (
    ['apres-demain', 'apres demain', 'day after tomorrow', 'the day after tomorrow'].includes(text)
  )
    return resolved(shift(anchor, 2));
  const duration =
    /^(?:dans|sous|in|within) (\d{1,3}|[a-z]+) (jours?|days?|semaines?|weeks?|mois|months?)$/.exec(
      text,
    );
  if (duration) {
    const amount = numbers.get(duration[1]!) ?? Number(duration[1]);
    if (!Number.isInteger(amount) || amount <= 0) return unresolved;
    if (/^(mois|month)/.test(duration[2]!)) {
      const start = monthStart(anchor, amount);
      const date = calendarDate(start.slice(0, 7), Number(anchor.slice(8)));
      // Do not turn January 31 + one month into a March deadline.
      return date ? resolved(date) : unresolved;
    }
    return resolved(shift(anchor, amount * (/^(week|semaine)/.test(duration[2]!) ? 7 : 1)));
  }
  if (['la semaine prochaine', 'semaine prochaine', 'next week'].includes(text)) {
    const start = shift(anchor, 8 - (weekday(anchor) || 7));
    return { status: 'INTERVAL', start, end: shift(start, 6) };
  }
  if (['le mois prochain', 'mois prochain', 'next month'].includes(text))
    return monthRange(monthStart(anchor, 1));
  const period =
    /^(?:(debut|mi|milieu|fin|early|mid|late|end|beginning)(?: de| of)?[ -])?([a-z]+)$/.exec(text);
  const month = period && months.get(period[2]!);
  if (period && month != null) {
    const start = monthStart(anchor, (month + 1 - Number(anchor.slice(5, 7)) + 12) % 12);
    const modifier = period[1];
    if (!modifier) return monthRange(start);
    const part = ['mi', 'milieu', 'mid'].includes(modifier)
      ? 'MID'
      : ['fin', 'late', 'end'].includes(modifier)
        ? 'END'
        : 'START';
    return { status: 'IMPRECISE', month: start.slice(0, 7), part };
  }
  return namedDate(text, anchor);
}

export function resolveDeadline(input: {
  expression: string | null;
  meetingStartedAt: string;
  timeZone?: string;
}): DeadlineResolution {
  const { expression, meetingStartedAt, timeZone } = input;
  if (expression === null || !expression.trim()) return { status: 'NONE' };
  if (expression.length > 160) return unresolved;
  const anchor = meetingDay(meetingStartedAt, timeZone);
  if (!anchor) return unresolved;
  const text = expression
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll('’', "'")
    .trim()
    .replace(/[.!]$/, '')
    .replace(/,\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^d'ici (?=(?:\d+|[a-z]+) (?:jours?|semaines?|mois)$)/, 'dans ')
    .replace(/^(?:pour|by|on|d'ici) /, '')
    .replace(/^le /, '')
    .replace(/\b(\d{1,2})(?:st|nd|rd|th|er)\b/g, '$1');
  const result = interpret(text, anchor);
  // Keep output within the four-digit years supported by the date contract.
  if ('date' in result && result.date.length !== 10) return unresolved;
  if ('month' in result && !/^\d{4}-\d{2}$/.test(result.month)) return unresolved;
  if ('candidates' in result && result.candidates.some((d) => d.length !== 10)) return unresolved;
  if ('start' in result && (result.start.length !== 10 || result.end.length !== 10))
    return unresolved;
  return result;
}
