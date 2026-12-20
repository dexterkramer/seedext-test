import { test, expect } from 'vitest';
import { simulate } from './simulator.js';

test('only explicit first-person commitments use a resolved internal speaker', () => {
  const segments = [
    { id: 's1', userId: 'u-102', text: 'Je rédige un avenant.' },
    { id: 's2', userId: null, text: 'Je publie l’annonce.' },
    { id: 's3', userId: 'u-103', text: 'On vous recontacte.' },
    { id: 's4', userId: 'u-103', text: 'On part sur deux lots.' },
  ];
  const items = simulate(segments);
  expect(items).toEqual(simulate(segments));
  expect(items.map((i) => [i.kind, i.segmentId, i.assigneeUserId])).toEqual([
    ['ACTION', 's1', 'u-102'],
    ['ACTION', 's2', null],
    ['ACTION', 's3', null],
    ['DECISION', 's4', null],
  ]);
});
test('unmatched input produces no invented suggestions', () => {
  expect(simulate([{ id: 's1', userId: null, text: 'No updates today.' }])).toEqual([]);
});
