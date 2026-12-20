import { test, expect } from 'vitest';
import { plan, resolve, byteEstimate } from './core.js';
import { simulatorBudget } from '@seedext/db';
import { simulate as extract } from './simulator.js';

function simulate(rows: { id: string; userId: string | null; text: string }[]) {
  const [chunk] = plan(
    rows.map((s, i) => ({ ...s, position: i + 1, speaker: 'Speaker ' + i })),
    simulatorBudget,
    byteEstimate,
  );
  return resolve(chunk!, extract(chunk!.lines));
}

test('only explicit first-person commitments use a resolved internal speaker', () => {
  const segments = [
    { id: 's1', userId: 'u-102', text: 'Je rédige un avenant.' },
    { id: 's2', userId: null, text: 'Je publie l’annonce.' },
    { id: 's3', userId: 'u-103', text: 'On vous recontacte.' },
    { id: 's4', userId: 'u-103', text: 'On part sur deux lots.' },
  ];
  const items = simulate(segments);
  expect(items).toEqual(simulate(segments));
  expect(items.map((i) => [i.kind, i.segmentIds[0], i.assigneeUserId])).toEqual([
    ['ACTION', 's1', 'u-102'],
    ['ACTION', 's2', null],
    ['ACTION', 's3', null],
    ['DECISION', 's4', null],
  ]);
});
test('unmatched input produces no invented suggestions', () => {
  expect(simulate([{ id: 's1', userId: null, text: 'No updates today.' }])).toEqual([]);
});
