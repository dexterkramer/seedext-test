// Run from the repository root with Node 20+ and Git. No packages or writes.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { test } from 'node:test';

const root = 'seedext-exercice-data/';
const read = (file) => JSON.parse(readFileSync(root + file, 'utf8'));
const orgs = read('organizations.json');
const users = read('users.json');
const meetings = read('meetings.json');
const byUser = new Map(users.map((u) => [u.id, u]));
const unique = (ids) => assert.equal(new Set(ids).size, ids.length);

test('repository references and private file exclusion from the index', () => {
  for (const path of ['AGENTS.md', 'ARCHITECTURE.md', 'IMPLEMENTATION_PLAN.md',
    'IMPLEMENTATION_LOG.md', 'README.md', 'DECISIONS.md', 'AI_USAGE.md',
    'NEXT.md', 'RUNBOOK.md', root + 'README.md']) {
    assert.ok(statSync(path).size > 0, path);
  }
  const email = 'RECRUITMENT_EMAIL.md';
  execFileSync('git', ['check-ignore', '-q', email]);
  assert.equal(execFileSync('git', ['ls-files', '--', email]).length, 0);
});

test('original 16 files, including exact README and transcript bytes', () => {
  const files = readdirSync(root, { recursive: true })
    .map((path) => path.replaceAll('\\', '/'))
    .filter((path) => statSync(root + path).isFile()).sort();
  assert.equal(files.length, 16);
  const hash = createHash('sha256');
  for (const path of files) {
    hash.update(path + '\0').update(readFileSync(root + path)).update('\0');
  }
  assert.equal(hash.digest('hex'), '3dd624e642dc07512bae819d4b24ffe08aaf1cc1801254b3036e28b0d8a3aa1a');
});

test('membership, owners, participants and the single invalid declaration', () => {
  assert.deepEqual([orgs.length, users.length, meetings.length], [2, 22, 12]);
  for (const rows of [orgs, users, meetings]) unique(rows.map((row) => row.id));
  for (const u of users) {
    assert.ok(orgs.some((o) => o.id === u.organization_id));
    assert.ok(['admin', 'member'].includes(u.role));
  }
  assert.equal(users.filter((u) => u.role === 'admin').length, 3);
  const invalid = [];
  let valid = 0;
  for (const m of meetings) {
    assert.ok(m.participant_ids.includes(m.owner_id));
    unique([...m.participant_ids, ...m.shared_with]);
    for (const id of m.participant_ids) assert.equal(byUser.get(id).organization_id, m.organization_id);
    for (const id of m.shared_with) {
      if (byUser.get(id).organization_id === m.organization_id) valid++;
      else invalid.push([m.id, id]);
    }
    if (m.id === 'm-010') assert.ok(m.shared_with.includes('u-201'));
    if (m.id === 'm-005') assert.equal(m.shared_with.length, 0);
  }
  assert.equal(meetings.flatMap((m) => m.participant_ids).length, 44);
  assert.deepEqual(invalid, [['m-010', 'u-103']]);
  assert.equal(valid, 10);
});

test('turn shape, timing, speaker scope, language markers and volume', () => {
  let minutes = 0, count = 0, words = 0, bytes = 0, external = 0;
  for (const m of meetings) {
    assert.match(m.id, /^m-\d{3}$/);
    assert.equal(m.transcript, 'transcripts/' + m.id + '.json');
    const { meeting_id, turns } = read(m.transcript);
    assert.equal(meeting_id, m.id);
    assert.ok(Array.isArray(turns) && turns.length > 0);
    assert.ok(Number.isFinite(Date.parse(m.started_at)));
    const speakers = new Set();
    let end = 0, size = 0;
    for (const t of turns) {
      assert.ok(Number.isFinite(t.start) && Number.isFinite(t.end));
      assert.ok(end <= t.start && t.start < t.end && t.end <= 60 * m.duration_minutes, m.id);
      end = t.end;
      assert.ok(t.speaker.trim() && t.text.trim(), m.id);
      speakers.add(t.speaker);
      size += t.text.trim().split(/\s+/).length;
    }
    for (const person of m.external_participants) assert.ok(speakers.delete(person.name), m.id);
    for (const id of m.participant_ids) speakers.delete(byUser.get(id).name);
    if (m.id === 'm-012') {
      assert.equal(m.source, 'import');
      assert.deepEqual(m.participant_ids, ['u-212']);
      assert.deepEqual([...speakers].sort(), ['Speaker 1', 'Speaker 2', 'Speaker 3']);
    } else assert.equal(speakers.size, 0, m.id);
    if (m.id === 'm-006') {
      assert.equal(m.language, 'fr,en');
      assert.ok(turns.some((t) => /\b(the|and|we|you)\b/i.test(t.text)));
      assert.ok(turns.some((t) => /\b(le|les|nous|vous)\b/i.test(t.text)));
    }
    if (m.id === 'm-004') assert.deepEqual([m.duration_minutes, turns.length, size], [125, 1142, 13354]);
    else assert.ok(m.duration_minutes >= 2 && m.duration_minutes <= 4);
    minutes += m.duration_minutes;
    count += turns.length;
    words += size;
    bytes += statSync(root + m.transcript).size;
    external += m.external_participants.length;
  }
  assert.deepEqual([minutes, count, words, bytes, external], [164, 1435, 17584, 255441, 5]);
});
