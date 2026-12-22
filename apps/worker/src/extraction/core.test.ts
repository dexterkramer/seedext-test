import { readFileSync } from 'node:fs';
import { test, expect } from 'vitest';
import { loadFixtures } from '../../../../packages/db/src/fixtures.js';
import { simulation, simulatorBudget as budget } from '@seedext/db';
import {
  plan,
  byteEstimate as counter,
  compact,
  resolve,
  consolidate,
  fingerprint,
  BudgetExhausted,
  normalize,
} from './core.js';
import { simulate } from './simulator.js';

const { records } = loadFixtures();
const baseline = JSON.parse(readFileSync('apps/worker/test/baseline.json', 'utf8'));
const meeting = (id: string) => records.find((r) => r.meeting.id === id)!.segments;

test('all 1435 original turns survive compact encoding with bounded overlap and output room', () => {
  let total = 0;
  for (const { meeting, segments } of records) {
    const chunks = plan(segments, budget, counter);
    expect(chunks.length).toBe(meeting.id === 'm-004' ? 14 : 1);
    const seen = new Set<number>();
    for (const chunk of chunks) {
      const rows = JSON.parse(chunk.input.slice(chunk.input.lastIndexOf('\n') + 1));
      expect(rows.length).toBe(chunk.turns.length);
      expect(chunk.inputTokens).toBe(counter.count(chunk.input));
      expect(chunk.inputTokens + budget.maxOutputTokensPerCall).toBeLessThanOrEqual(
        budget.contextTokens,
      );
      let overlap = 0;
      for (const [id, speaker, text] of rows) {
        if (seen.has(id)) overlap++;
        expect(speaker).toMatch(/^S\d+$/);
        expect(text === segments[id - 1]?.text).toBe(true);
        seen.add(id);
      }
      expect(overlap).toBeLessThanOrEqual(budget.overlapTurns);
      expect(overlap).toBeLessThan(rows.length);
    }
    expect([...seen]).toEqual(segments.map((s) => s.position));
    total += seen.size;
  }
  expect(total).toBe(1435);
});

test('simulator baseline matches short, long, bilingual, empty and anonymous references', () => {
  for (const [id, expected] of Object.entries(baseline)) {
    const chunks = plan(meeting(id), budget, counter);
    const items = chunks.flatMap((c) => resolve(c, compact.parse(simulate(c.lines))));
    const result = consolidate(items);
    expect(result.items.map((x) => [x.kind, ...x.segmentIds, x.assigneeUserId])).toEqual(expected);
  }
});

test('turns remain verbatim and an oversized turn fails closed even when overlap is dropped', () => {
  const segments = meeting('m-006')
    .slice(0, 2)
    .map((s) => ({ ...s, text: '  A\nB 👋  ' }));
  const single = plan(segments.slice(0, 1), budget, counter)[0]!;
  const small = { ...budget, maxInputTokensPerCall: single.inputTokens };
  expect(plan(segments, small, counter).map((c) => c.lines.length)).toEqual([1, 1]);
  expect(single.lines[0]![2]).toBe(segments[0]!.text);
  expect(() =>
    plan(segments, { ...small, maxInputTokensPerCall: single.inputTokens - 1 }, counter),
  ).toThrow(BudgetExhausted);
  expect(() => normalize(segments.reverse())).toThrow();
  expect(
    plan(meeting('m-004'), budget, { id: 'test', estimated: false, count: () => 1 }),
  ).toHaveLength(1);
});

test('external and anonymous speakers retain labels without account inference', () => {
  for (const id of ['m-004', 'm-012']) {
    const chunks = plan(meeting(id), budget, counter);
    const c = chunks.find((c) => c.turns.some((t) => !t.userId))!;
    const turn = c.turns.find((t) => !t.userId)!;
    if (id === 'm-004') expect(turn.externalId).toBeTruthy();
    else expect(turn.speaker).toMatch(/^Speaker /);
    const [item] = resolve(c, {
      actions: [
        { title: 'Verify', assignee: turn.speakerId, dueDate: null, sources: [turn.position] },
      ],
      decisions: [],
    });
    expect(item?.assigneeUserId).toBeNull();
    expect(item?.assigneeLabel === turn.speaker).toBe(true);
  }
});

test('rejects fabricated source, unsupported assignee or date, verbose fields and invalid structure', () => {
  const c = plan(meeting('m-001'), budget, counter)[0]!;
  const valid = simulate(c.lines);
  const action = valid.actions[0]!;
  for (const invalid of [
    { sources: [] },
    { assignee: 'u-104' },
    { dueDate: '2027-02-30' },
    { quote: 'copy' },
    { title: ' ' },
  ])
    expect(compact.safeParse({ ...valid, actions: [{ ...action, ...invalid }] }).success).toBe(
      false,
    );
  for (const [invalid, code] of [
    [{ sources: [999] as number[] }, 'UNKNOWN_SOURCE'],
    [{ assignee: 'S999' }, 'UNSUPPORTED_SPEAKER'],
    [{ dueDate: '2026-03-01' }, 'UNSUPPORTED_DATE'],
  ] as const)
    expect(() => resolve(c, { ...valid, actions: [{ ...action, ...invalid }] })).toThrow(code);
  expect(compact.safeParse({ actions: [] }).success).toBe(false);
});

test('fingerprints bind tenant, run, configuration, speaker mapping, exact input and overlap', () => {
  const identity = {
    id: 'a',
    meetingId: 'm-004',
    organizationId: 'org',
    transcriptHash: 'hash',
    ...simulation,
  };
  const chunk = plan(meeting('m-004'), budget, counter)[1]!;
  const original = fingerprint(identity, budget, counter, chunk);
  for (const key of Object.keys(identity))
    expect(fingerprint({ ...identity, [key]: 'changed' }, budget, counter, chunk)).not.toBe(
      original,
    );
  expect(fingerprint(identity, { ...budget, overlapTurns: 0 }, counter, chunk)).not.toBe(original);
  expect(fingerprint(identity, budget, counter, { ...chunk, input: chunk.input + ' ' })).not.toBe(
    original,
  );
  expect(
    fingerprint(identity, budget, counter, { ...chunk, turns: chunk.turns.slice(1) }),
  ).not.toBe(original);
  expect(fingerprint(identity, budget, counter, plan(meeting('m-004'), budget, counter)[1]!)).toBe(
    original,
  );
});

test('consolidation unions exact evidence and retains competing assignees and dates', () => {
  const fact = {
    kind: 'ACTION' as const,
    title: 'Check figures',
    assigneeUserId: 'u-102',
    assigneeLabel: null,
    dueDate: null,
    segmentIds: ['s1'],
  };
  const result = consolidate([
    fact,
    fact,
    { ...fact, title: 'Check  figures', segmentIds: ['s2'] },
    { ...fact, assigneeUserId: 'u-103' },
    { ...fact, dueDate: '2027-02-01' },
  ]);
  expect(result.conflicts).toEqual([[0, 1, 2]]);
  expect(result.items[0]?.segmentIds).toEqual(['s1', 's2']);
  expect(consolidate(result.items)).toEqual(result);
});
