// Read-only evidence evaluation of a completed run, independent of later human edits.
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { URL } from 'node:url';

const reference = JSON.parse(
  readFileSync(new URL('./m004.reference.json', import.meta.url), 'utf8'),
);
const project = process.argv[2];
if (!/^[a-z0-9][a-z0-9_-]*$/.test(project ?? '')) throw new Error('Provide a Compose project name');

// Only types and turn IDs cross the database boundary.
const sql = `
BEGIN READ ONLY;
SELECT jsonb_build_object('profile',r."promptVersion",'items',(
 SELECT coalesce(jsonb_agg(jsonb_build_object('kind',i->'kind','sources',i->'segmentIds')), '[]')
 FROM jsonb_array_elements(r.result->'items') i))
FROM "ExtractionRun" r JOIN "Meeting" m ON m.id=r."meetingId"
JOIN "Organization" o ON o.id=m."organizationId"
WHERE o."sourceSystem"='seedext' AND o."externalId"='org-tilleul'
AND m."sourceSystem"='seedext' AND m."externalId"='m-004'
AND r.state='COMPLETED' AND r.model='openai'
ORDER BY r."createdAt" DESC LIMIT 1;
COMMIT;`;
const raw = execFileSync(
  'docker',
  [
    'compose',
    '-p',
    project,
    'exec',
    '-T',
    'postgres',
    'psql',
    '-U',
    'seedext',
    '-d',
    'seedext',
    '-qAt',
    '-v',
    'ON_ERROR_STOP=1',
  ],
  { input: sql, encoding: 'utf8' },
);
if (!raw.trim()) throw new Error('No completed OpenAI run for m-004');
const { profile, items } = JSON.parse(raw);
function score(tp, predicted, expected) {
  const pct = (n, d) => (d ? Number(((100 * n) / d).toFixed(1)) : null);
  return {
    tp,
    fp: predicted - tp,
    fn: expected - tp,
    precision: pct(tp, predicted),
    recall: pct(tp, expected),
    f1: pct(2 * tp, predicted + expected),
  };
}
function evaluate(kind, labels) {
  const proposals = items.filter((i) => i.kind === kind);
  const matches = new Map();
  // Maximum one-to-one matching. A recap or duplicate cannot earn multiple hits.
  function assign(index, seen) {
    for (const label of labels) {
      if (
        seen.has(label.turn) ||
        ![label.turn, ...(label.alternatives ?? [])].some((n) =>
          proposals[index].sources.includes('s' + n),
        )
      )
        continue;
      seen.add(label.turn);
      if (!matches.has(label.turn) || assign(matches.get(label.turn), seen)) {
        matches.set(label.turn, index);
        return true;
      }
    }
    return false;
  }
  proposals.forEach((_, i) => assign(i, new Set()));
  const used = new Set(matches.values());
  return {
    ...score(matches.size, proposals.length, labels.length),
    missing: labels.filter((l) => !matches.has(l.turn)).map((l) => l.turn),
    extra: proposals.filter((_, i) => !used.has(i)).map((p) => p.sources),
  };
}
const actions = evaluate('ACTION', reference.actions);
const decisions = evaluate('DECISION', reference.decisions);
const timed = reference.actions.filter((a) => a.timing !== null);
console.log(
  JSON.stringify({
    profile,
    version: reference.version,
    actions,
    decisions,
    overall: score(
      actions.tp + decisions.tp,
      items.length,
      reference.actions.length + reference.decisions.length,
    ),
    timedHits: timed.filter((a) => !actions.missing.includes(a.turn)).length,
    timedTotal: timed.length,
  }),
);
