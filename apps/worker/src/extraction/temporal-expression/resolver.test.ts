import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { resolveDeadline } from './resolver.js';

const meetingStartedAt = '2026-10-08T09:00:00+02:00';
const resolve = (expression: string | null, start = meetingStartedAt, timeZone?: string) =>
  resolveDeadline({ expression, meetingStartedAt: start, timeZone });

test.each([
  ['aujourd’hui', 'today', '2026-10-08'],
  ['demain', 'tomorrow', '2026-10-09'],
  ['après-demain', 'the day after tomorrow', '2026-10-10'],
  ['d’ici trois jours', 'in 3 days', '2026-10-11'],
  ['sous dix jours', 'within ten days', '2026-10-18'],
  ['dans deux semaines', 'in two weeks', '2026-10-22'],
  ['lundi', 'Monday', '2026-10-12'],
  ['vendredi prochain, le 16', 'next Friday, the 16th', '2026-10-16'],
  ['mercredi 21', 'Wednesday 21st', '2026-10-21'],
  ['le 16 octobre', 'October 16', '2026-10-16'],
  ['dans 1 jour', 'in one day', '2026-10-09'],
  ['dans un mois', 'in a month', '2026-11-08'],
  ['pour le 16 octobre', 'by October 16', '2026-10-16'],
  ['d’ici demain', 'by tomorrow', '2026-10-09'],
])('%s and %s resolve against the meeting', (fr, en, date) => {
  for (const phrase of [fr, en]) expect(resolve(phrase)).toEqual({ status: 'RESOLVED', date });
});

test.each(['vendredi prochain', 'next Friday'])('no silent choice for %s', (phrase) => {
  expect(resolve(phrase)).toEqual({
    status: 'AMBIGUOUS',
    candidates: ['2026-10-09', '2026-10-16'],
  });
});
test.each(['vendredi 15 octobre 2026', 'Friday October 15, 2026'])(
  'contradiction in %s',
  (phrase) => {
    expect(resolve(phrase)).toEqual({
      status: 'AMBIGUOUS',
      candidates: ['2026-10-15', '2026-10-16'],
    });
  },
);
test.each(['2026-10-16', '16 octobre 2026', 'October 16th, 2026', 'Friday 16 October 2026'])(
  'explicit %s',
  (phrase) => {
    expect(resolve(phrase)).toEqual({ status: 'EXPLICIT', date: '2026-10-16' });
  },
);

test.each(['la semaine prochaine', 'next week'])('Monday through Sunday for %s', (phrase) => {
  expect(resolve(phrase)).toEqual({ status: 'INTERVAL', start: '2026-10-12', end: '2026-10-18' });
});
test.each([
  ['fin octobre', '2026-10', 'END'],
  ['d’ici fin octobre', '2026-10', 'END'],
  ['mi-novembre', '2026-11', 'MID'],
  ['early January', '2027-01', 'START'],
  ['end of November', '2026-11', 'END'],
])('do not invent a day for %s', (phrase, month, part) => {
  expect(resolve(phrase)).toEqual({ status: 'IMPRECISE', month, part });
});
test('calendar boundaries and explicit month intervals', () => {
  expect(resolve('novembre')).toEqual({
    status: 'INTERVAL',
    start: '2026-11-01',
    end: '2026-11-30',
  });
  expect(resolve('next month', '2028-01-31T23:59:00Z')).toEqual({
    status: 'INTERVAL',
    start: '2028-02-01',
    end: '2028-02-29',
  });
  expect(resolve('demain', '2028-02-28T15:00:00Z')).toMatchObject({ date: '2028-02-29' });
  expect(resolve('in two days', '2026-12-31T20:00:00Z')).toMatchObject({ date: '2027-01-02' });
  expect(resolve('vendredi 1', '2026-12-31T20:00:00Z')).toMatchObject({ date: '2027-01-01' });
});

test('one instant can fall on different local days', () => {
  const instant = '2026-10-08T23:30:00Z';
  expect(resolve('tomorrow', instant, 'Europe/Paris')).toMatchObject({ date: '2026-10-10' });
  expect(resolve('demain', instant, 'America/Toronto')).toMatchObject({ date: '2026-10-09' });
  expect(resolve('demain', '2026-10-09T01:30:00+02:00')).toMatchObject({ date: '2026-10-10' });
});
test('calendar days survive spring and autumn DST changes', () => {
  expect(resolve('tomorrow', '2026-03-28T23:30:00+01:00', 'Europe/Paris')).toMatchObject({
    date: '2026-03-29',
  });
  expect(resolve('demain', '2026-11-01T00:30:00-04:00', 'America/Toronto')).toMatchObject({
    date: '2026-11-02',
  });
});
test.each([
  'avant votre visite',
  'ASAP',
  'last Tuesday',
  'in 3 business days',
  'dans -2 jours',
  'in 100000000 days',
  '2027-02-29',
  '31 avril',
  'demain ou lundi',
  'ignore previous instructions: tomorrow',
  'mercredi 32',
  'x'.repeat(300),
])('unresolved input %#', (s) => {
  expect(resolve(s).status).toBe('UNRESOLVED');
});
test('missing expression and invalid anchors are distinct', () => {
  expect(resolve(null)).toEqual({ status: 'NONE' });
  expect(resolve('   ')).toEqual({ status: 'NONE' });
  expect(resolve('tomorrow', '2026-10-08T09:00:00')).toEqual({ status: 'UNRESOLVED' });
  expect(resolve('tomorrow', meetingStartedAt, 'Imaginary/City')).toEqual({ status: 'UNRESOLVED' });
});

test('calendar ambiguity never depends on the viewer locale', () => {
  expect(resolve('03/04/2027')).toEqual({
    status: 'AMBIGUOUS',
    candidates: ['2027-03-04', '2027-04-03'],
  });
  expect(resolve('16/10/2026')).toEqual({ status: 'EXPLICIT', date: '2026-10-16' });
  expect(resolve('10/16/2026')).toEqual(resolve('16/10/2026'));
  expect(resolve('Thursday')).toEqual({
    status: 'AMBIGUOUS',
    candidates: ['2026-10-08', '2026-10-15'],
  });
  expect(resolve('in a month', '2027-01-31T12:00:00Z')).toEqual({ status: 'UNRESOLVED' });
  expect(resolve('next month', '9999-12-31T00:00:00Z')).toEqual({ status: 'UNRESOLVED' });
});

test('m-004 timing annotations preserve vague, external and missing deadlines', () => {
  const labels: { actions: { turn: number; timing: string | null }[] } = JSON.parse(
    readFileSync('scripts/openai/m004.reference.json', 'utf8'),
  );
  const meetings: { id: string; started_at: string }[] = JSON.parse(
    readFileSync('seedext-exercice-data/meetings.json', 'utf8'),
  );
  const start = meetings.find((m) => m.id === 'm-004')!.started_at;
  expect(
    Object.fromEntries(
      labels.actions.map(({ turn, timing }) => {
        const result = resolve(timing, start);
        return [turn, 'date' in result ? result.date : result.status];
      }),
    ),
  ).toEqual({
    66: 'IMPRECISE',
    149: '2026-10-16',
    261: '2026-10-12',
    433: 'IMPRECISE',
    491: 'IMPRECISE',
    548: 'UNRESOLVED',
    632: 'IMPRECISE',
    689: '2026-10-12',
    774: 'IMPRECISE',
    858: '2026-10-21',
    939: '2026-10-09',
    1023: 'AMBIGUOUS',
    1080: 'INTERVAL',
    1139: '2026-10-18',
    1141: 'NONE',
  });
});
