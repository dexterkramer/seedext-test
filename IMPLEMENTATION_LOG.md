# Implementation journal

## M00 — 2026-12-20 — Gate passed, awaiting human acceptance

The existing seedext-test repository started clean on main at f873d81 with
origin/main reported gone. Reviewed AGENTS.md, ARCHITECTURE.md, IMPLEMENTATION_PLAN.md,
the local recruiter instructions and seedext-exercice-data/README.md. Follow one
approved milestone at a time, verify before committing and wait for human review.
No application scaffolding, installation, import or services.

### Input baseline

- 2 organizations, 22 single-organization users (3 admins), 12 meetings,
  44 internal attendances including every owner. Five meeting-scoped external
  records across m-004, m-006 and m-009 confer no account access.
- 11 share declarations. Only m-010 to u-103 crosses organizations.
  At import reject and report it, retain u-201 and the other nine valid grants.
  Same-organization approved-results access is a product decision. No admin bypass.
- 12 JSON transcripts (255,441 bytes), 1,435 ordered turns, 164 declared minutes,
  17,584 whitespace-delimited words. Each meeting_id matches its file. Turn
  start/end values are seconds. Declared durations need not equal final timestamps.
- m-004 accounts for 125 minutes, 1,142 turns and 13,354 words. The other
  meetings last 2–4 minutes. m-006 uses the string `fr,en` with both language
  markers. The imported m-012 has one participant and three anonymous labels.
  Preserve labels without inferring identity. No dataset contradiction found.

### Checks and risks

- Git status, log, ls-files, ls-tree and hash-object --no-filters confirmed
  all 16 supplied files matched the initial tree. Git diff against HEAD for
  seedext-exercice-data was empty. Added a -text rule to avoid checkout conversion.
- Node 26.13.0 and Git only. The three fixture checks passed in isolation.
  SHA-256 covers sorted relative paths and raw bytes, each followed by NUL.
  Recheck before M03 import. The initial rg lookup failed, so I used Select-String.
- The initial commit already tracked the private file. The user chose to keep
  main and defer history cleanup. Added a root ignore rule, verified with
  `git check-ignore -v --no-index RECRUITMENT_EMAIL.md`. The attempted
  `git rm --cached -- RECRUITMENT_EMAIL.md` failed creating .git/index.lock
  (permission denied). The local bytes are unchanged. The index still lists it.
- `node --test checks/m00.mjs` on the real index had 3 passes, 1 failure
  (private file exclusion), 0 skips. Rehearsed with a temporary GIT_INDEX_FILE,
  `git read-tree HEAD` and the same cached removal. Only the private path was
  removed there and all 4 checks passed, 0 skipped. The temporary index was
  discarded. This does not pass the actual repository gate.
- Do not submit this repository or its .git directory until the historical
  exposure is resolved. No push. M01 awaits the index fix and M00 acceptance.
  Delivery risk is high given the M08 backend, M10 browser journey and M15–M16
  hardening and clean-start gates still ahead. No scope changes approved.

### Recheck after local repository reinitialization

The user reinitialized main. The previous email exposure is resolved in this
local repository. No refs or remotes were present. The private file remains
unchanged locally, ignored by Git and absent from the 23 staged paths and
local object database. No external repository was checked.

- `node --test checks/m00.mjs` on the real index passed all 4 tests, 0 failed,
  0 skipped. The dataset checksum matches the original.
- Reviewed `git diff --cached --stat` and screened staged files for common
  key patterns and correspondence markers. No matches. The staged whitespace
  check flagged two Markdown line breaks in the plan. Removed them while
  replacing the stale planning status with a reference to this journal.
- `git add -- .gitignore` still failed creating .git/index.lock. The workspace
  cannot stage the updated plan and journal or commit. M01 remains on hold.

### Post-commit verification — 2026-12-20

The earlier staging blocker is resolved. `git log --all --stat` shows the
initial M00 files in 8f4b63f and the plan and journal update in ac33e7e.
The working tree on main was clean before this correction.

- `node --test checks/m00.mjs` passed 4/4 with 0 failures and 0 skips.
  `git diff --exit-code 8f4b63f -- seedext-exercice-data` was empty.
  PowerShell confirmed 3 external records in m-004 and 1 each in m-006 and m-009.
- `git check-ignore -v`, `git ls-files` and `git log --all` confirmed local
  exclusion of the private file. Neither raw nor Git-filtered content hashes
  appeared in `git cat-file --batch-all-objects`. Exclude the local file
  explicitly if packaging the working directory at M16.
- No services ran or were required. No dataset discrepancies or scope changes.
  M01 awaits approval. Delivery risk remains high through M08, M10 and M15–M16.

## M01 — 2026-12-20 — Gate passed, awaiting human acceptance

M00 approved. Added the pnpm 11.25.0 workspace and lockfile, strict TypeScript,
tsx, ESLint, Prettier, Vitest, README and basic CI with pinned Gitleaks.
Only the shared Zod application names, Fastify listener, React/Vite shell and
one-shot worker are present. No business routes, services or scope changes.

- Registry DNS required an approved install outside the sandbox. pnpm paused
  for esbuild script policy. I duplicated its generated YAML key, caught by
  the next install. Kept one `allowBuilds` entry with esbuild disabled.
  The packaged binary worked without the install script.
- `pnpm install --frozen-lockfile` and `pnpm verify` passed locally (Node
  26.13.0 for application commands) and in a fresh temporary checkout of the
  staged files (Node 24.22.3, empty node_modules, cached packages). Each run
  passed typecheck, lint, formatting, 4 M00 checks and 4 Vitest tests with
  0 failures or skips. All four workspace builds succeeded.
- Tested Fastify over HTTP, React static rendering, worker process exit and
  contract validation. Additional Node probes confirmed source and built API
  404s, Vite dev and preview HTML and JS responses, `pnpm dev:worker` and
  compiled worker output. No browser journey or external services required.
- Reviewed staged files and checked whitespace and common private markers.
  Hosted CI and Gitleaks remain unverified. Docker Desktop's Linux engine
  was unavailable locally. Restore it before M03 integration tests.
  Delivery risk remains high through M08, M10 and M15–M16. M02 awaits approval.

## M02 — 2026-12-20 — Gate passed, awaiting human acceptance

M01 approved. Added immutable Zod settings, server-only secret-file handling,
example environments and a public-only web path. API requires explicit demo
mode. Worker defaults to simulation and validates model/key only for llm mode.
Added Pino events, server-generated request IDs, Helmet, a per-IP limit
(120/minute by default), native liveness, public tRPC ping and Docker targets.
No CORS, provider calls, business endpoints or infrastructure dependencies.

- `pnpm install --frozen-lockfile` and `pnpm verify` passed. Typecheck,
  ESLint, Prettier and six workspace builds passed. 29 checks passed, 0 failed
  or skipped (4 M00, 24 Vitest including M01, 1 production asset scan).
  Real loopback HTTP covered 200/400/404/429, headers, correlation and safe
  errors. Used real temporary secret files and subprocess startup checks.
- Started Docker Desktop. Built api, worker and static web targets. Isolated
  containers returned live HTTP 200 and simulated worker startup without keys.
  Checked exclusions in the API image. Pinned Gitleaks scanned the staged diff
  with no findings. Hosted CI was not run.
- TypeScript and Docker caught an untyped tRPC context. Added the adapter
  type. A redaction test caught Pino copying synthetic error text into msg.
  Removing msg produced invalid JSON, so use a fixed censor and structured
  events. ESLint caught a missing Node process import in the asset check.
  Made the Vite config import explicit after a loader warning.
- Development server images retain build tools. Limits are per process.
  No scope changes. Delivery risk remains high with M03–M08 backend work,
  M09–M10 UI and M15–M16 hardening and clean startup ahead. M03 awaits approval.

## M03 — 2026-12-20 — Gate passed, awaiting human acceptance

M02 approved. Added PostgreSQL 17 Compose services, Prisma 7.10.1 with the
PostgreSQL adapter, initial migration and tenant, evidence and immutability
constraints. API readiness checks the migrated database with bounded timeouts.
Only the init container mounts the fixtures, read-only. No M04 access procedures.

- Reproduced the four M00 checks before migration. `pnpm data:inspect` and
  real import agreed on 2 organizations, 22 users, 12 meetings, 1,435 turns,
  10 valid grants and one rejection (m-010 to u-103). Verified u-201 retained,
  exact source text, timings, meeting-local IDs and speaker links. New meeting
  insertion gates initial shares in one transaction. Reimport skips existing
  relationships to preserve revocations, so it does not repair missing rows.
- Prisma validation, client generation, frozen install and initial Compose
  build/start passed. HTTP readiness returned 200. Repeated migration and
  import succeeded without overwriting an edit or restoring a removed share.
- Initial recovery assertion failed (7 passes, 2 failures including the parent).
  A separate stop/start reproduced a changed ephemeral host port. Changed the
  integration test to pause/resume PostgreSQL at a stable address. The direct
  rerun passed all 9 checks including the parent. A malformed URL probe also
  exposed an unsafe URL constructor call. The first guard duplicated the field
  name (32/33 Vitest passed). Piped validation now checks URL syntax first.
- Final `pnpm verify` passed typecheck, lint, formatting, seven builds and
  38 checks (4 fixture, 33 Vitest, 1 asset). `pnpm test:integration` passed
  9/9 including the parent. Zero failed or skipped in both final runs.
  Separate `docker compose up --build --wait` and PostgreSQL restart probes
  confirmed readiness on the internal service hostname. The image smoke test
  preceded the final invalid-URL refinement. Removed isolated test volumes.
- Staged Gitleaks scan clean. Hosted CI not run. Local demo uses a shared
  bootstrap database role for init and API. Revisit privileges before real
  deployment. No scope changes. Risk remains high through M04–M08 authorization,
  review and async integration, M09–M10 UI and M15–M16 hardening and delivery.

## M04 — 2026-12-20 — Gate passed, awaiting human acceptance

M03 approved. The local demo selects a synthetic user via x-demo-user-id.
PostgreSQL supplies identity, organization and role on each request. Added
typed CASL/Prisma filters plus explicit tenant scope, tRPC middleware and
strict contracts for the public selector, viewer, meeting list, detail and
transcript. Private details expose transcript and activity permissions.
Shared details select approved summaries only. No M05 mutations or audit query.

- Frozen pnpm install passed. `pnpm test:auth` passed 8/8. `pnpm test:api`
  passed 7/7 including the parent, over real HTTP and isolated PostgreSQL.
  Verified all 22 lists, spoofed claims, m-005 admin denial, m-010 rejection
  for u-103, approved-only access for u-201 and loss of access after direct
  test fixture revocation. No real authentication is implied by demo headers.
- My initial HTTP test accessed unvalidated JSON. TypeScript rejected three
  accesses despite passing runtime tests. Added explicit tRPC envelope checks.
- Final `pnpm verify` passed typecheck, lint, formatting, seven builds and
  46 checks (4 fixture, 41 Vitest, 1 asset). `pnpm test:integration` passed
  16/16 including both parent tests. No failures or skips. Focused gates above
  overlap these totals. Hosted CI was not run.
- Fresh `docker compose up --build --wait` served m-010 as shared for u-201,
  participant for u-206 and 404 for u-103. Removed isolated projects and volumes.
  No scope changes. Delivery risk remains high through M05 review, M06–M08
  asynchronous integration, M09–M10 UI and M15–M16 final gates.

## M05 — 2026-12-20 — Gate passed, awaiting human acceptance

M04 approved. Added strict action/decision contracts, tenant-scoped corrections,
review and completion, immutable revisions, owner-only shares, My actions and
participant activity. Content edits return results to draft. Completion leaves
approval intact. Unchanged edits and repeated grants/revocations add no history.
My actions uses resolved IDs, excludes rejected items and requires private
access for drafts. Assignment alone confers no rights.

- Used deterministic test-only items, evidence and initial snapshots. The
  original importer still creates no review items. No extraction, UI, broker,
  new dependencies or schema changes.
- Focused Vitest policy and contract checks passed 18/18. The direct HTTP
  review suite passed 8/8 including its parent against isolated PostgreSQL.
  Two concurrent edits yielded one 200 and one 409. An audit constraint in
  the disposable database proved rollback of item, revision and share changes.
- `pnpm install --frozen-lockfile` and `pnpm verify` passed typecheck, lint,
  formatting, seven builds and 56 checks (4 fixture, 51 Vitest, 1 asset).
  `pnpm test:integration` passed 24/24 including three parents. Zero failed
  or skipped. The focused runs above overlap these totals.
- Fresh `docker compose up --build --wait` verified owner grant and revocation
  over HTTP, recipient detail 200 then 404, and two participant activity entries.
  Removed the isolated volumes. Hosted CI was not run. Delivery risk remains
  high through M06–M08 async integration, M09–M10 UI and M15–M16 final gates.

## M06 — 2026-12-20 — Gate passed, awaiting human acceptance

- M05 approved. Added the Prisma outbox migration and transaction helper,
  RabbitMQ 4, amqplib, a single dispatcher and a manual-ACK consumer.
  Compose runs the publisher only. The idempotent starter is a test stub.
  Delivery is at least once. Replay from the dead-letter queue is manual.
  No scope changes or Temporal integration.
- Prisma validation and an isolated AMQP publish, NACK, redelivery and ACK
  probe passed. `pnpm test:messaging` passed 7/7 before adding the timeout
  regression. Real PostgreSQL 17 and RabbitMQ exercised rollback, unroutable
  and offline sends, crash after confirmation, restart durability, interrupted
  acceptance, duplicate IDs, bounded retries, dead letters and worker dispatch.
- Fresh isolated `docker compose up --build --wait` and worker `--check`
  passed. API readiness returned 200, grant/revoke gave recipient 200 then
  404 and the participant saw both audit entries. Removed test volumes.
- TypeScript caught my mixed source and built Prisma imports. Aligned the
  integration clients on the built package. The first verification run had
  one worker subprocess timeout (56/57 Vitest passed). Raised the test-only
  startup limit from 5 to 15 seconds and asserted process errors explicitly.
  `pnpm exec vitest run apps/worker` then passed 15/15.
- `pnpm install --frozen-lockfile` passed. Final `pnpm verify` passed
  typecheck, lint, formatting, seven builds and 62 checks (4 fixture,
  57 Vitest, 1 asset). `pnpm test:integration` passed 32/32 including
  four parents and the starter timeout regression. Zero failures or skips
  on final runs. Focused counts overlap. Hosted CI was not run.
- Delivery risk remains high through Temporal and backend integration
  (M07–M08), the simulator UI (M09–M10) and final M15–M16 gates.

## M07 — 2026-12-20 — Gate passed, awaiting human acceptance

- M06 approved. Added the headless Temporal 1.11.0 CLI image with its own
  SQLite volume, health and namespace probes, worker-only configuration,
  TypeScript SDK 1.28.0 and graceful shutdown. The isolated Workflow calls
  one fake Activity with a three-attempt cap and 3s start-to-close timeout.
  No RabbitMQ starter wiring, extraction or business data in history.
- Initial SDK install stopped on pnpm build-script policy. Kept SWC and
  protobufjs scripts disabled. Frozen install and native SDK loading passed.
  An isolated Compose server passed health and namespace checks.
- `pnpm test:temporal` passed 7/7 including the parent. Checked duplicate
  starts before and after completion, transient retry, exhaustion, timeout,
  offline readiness and the same run resuming on attempt two after worker
  replacement and server restart. I initially filtered only TypeScript logs.
  The late completion exposed a native task token in test output. Routed
  native logs through the severity-only filter and verified clean rerun output.
- Fresh isolated `docker compose up --build --wait`, worker `--check`,
  real Workflow execution, API readiness, grant/revoke and activity checks
  passed. Removed temporary volumes. The server is for local development.
- Rebuilt and repeated the smoke after log filtering. SIGTERM yielded worker
  exit 0. `pnpm verify` passed typecheck, lint, formatting, seven builds
  and 67 checks (4 fixture, 62 Vitest, 1 asset). `pnpm test:integration`
  passed 40/40 including five parents and the focused Temporal suite.
  Real HTTP, PostgreSQL, RabbitMQ and Temporal ran with zero failures or
  skips. Hosted CI was not run. No scope deviations. Delivery risk remains
  high through M08 backend integration, M09–M10 UI and M15–M16 final gates.

## M08 — 2026-12-20 — Gate passed, awaiting human acceptance

- M07 approved. Added owner/participant tRPC request, status and explicit
  retry. A meeting row lock serializes fingerprint reuse and generation
  changes. Run, request audit and outbox commit together. The consumer ACKs
  after Temporal accepts the deterministic ID or confirms matching identity.
  Activities prepare, simulate, consolidate and atomically finalize drafts,
  evidence, initial revisions, completion audit and progress. No new services,
  dependencies, provider calls or scope changes.
- The first smoke failed at 85%. I omitted the required null due date on
  action snapshots. Initial extraction tests passed 4/8 including the parent
  in the totals. Continued polling hit HTTP 429. Fixed the snapshot, slowed
  test polling and kept the rate limit. `pnpm test:extraction` passed 8/8
  before adding completion rollback and exhausted starter checks. A read-only
  simulator pass over the 12 fixtures found 14 suggestions across 11 meetings
  and none for m-008. These counts describe the limited phrase rules only.
- Fixed TypeScript's optional workflow context check, a lint error for a
  missing error cause and two Prettier findings. After a session interruption
  I ran two Prisma generation steps concurrently and one failed with EEXIST.
  Reran the gates sequentially. `pnpm install --frozen-lockfile` and
  `pnpm verify` passed including typecheck, lint, formatting, seven builds
  and 72 checks (4 fixture, 67 Vitest, 1 asset). Zero skips or failures.
- All ten extraction checks including the parent passed in a subsequent
  integration run that was interrupted before the full suite finished.
  During the repeat, C: filled while Docker extracted a demo image layer.
  Docker Desktop stopped, interrupting integration and test teardown.
  Stopped the stalled test processes. After space was freed, restarted
  Docker and removed the interrupted test project and M08 smoke images.
- Repeated frozen install and verification passed. `pnpm test:integration`
  passed 50/50 including six parents, zero failures or skips. Real HTTP,
  PostgreSQL, RabbitMQ and Temporal exercised ACK ordering, redelivery,
  retries, rollback, duplicate safety and correction preservation. Two
  concurrent HTTP requests returned the same run in 50 ms with RabbitMQ
  stopped in this run. Focused counts overlap. Hosted CI was not run.
- Fresh `docker compose up --build --wait` and worker `--check` passed.
  The API persisted PENDING while RabbitMQ was stopped. After restart the
  same run completed and a fresh meeting read returned two drafts. Worker
  exit 0. Removed the isolated stack, its local images and volumes.
- Prolonged database downtime during failure reporting may require manual
  reconciliation. Delivery risk remains high for the M09–M10 simulator UI
  and M15–M16 hardening and submission gates. No scope changes approved.

## M09 — 2026-12-20 — Gate passed, awaiting human acceptance

- French React Router workspace with local Tailwind/shadcn-style primitives,
  Lucide and Sonner. Typed tRPC/TanStack Query owns lists, private transcripts,
  results and active-run polling. Per-viewer providers abort requests and
  clear caches on switch. Zustand tracks the public demo ID only. Session
  storage retains that ID for reloads. Vite proxies the default API port.
- Approved jsdom for tests only. Initial type checks exposed missing Node
  declarations for the router type and a Vitest context declaration outside
  the root project. Fixed both. Two initial web tests failed on duplicate
  error UI and an unavailable Node storage global. Consolidated the error
  state and checked abort, late responses and session storage directly.
  Lint caught a nonbreaking space in progress text, now styled with CSS.
- Manual browser checks against Vite and an isolated simulator stack covered
  desktop and mobile navigation, bilingual content, failure, retry, reload,
  drafts, navigation during extraction and recipient isolation.
- Two integration runs failed before extraction assertions. Reproduced
  RabbitMQ's cookie permission error on a new volume. The health CLI ran
  as root and could create the file before the broker. The probe now waits
  for a nonempty cookie and runs as rabbitmq. Two isolated Compose cold
  starts and service-account readability checks passed. Added a permanent
  regression check. No demo volumes were touched.
- `pnpm install --frozen-lockfile`, `pnpm data:inspect` and `pnpm verify`
  passed (4 fixture checks, 69 Vitest, 1 asset check, types, lint, formatting
  and 7 builds). Vite warned about dependency-level client directives.
- `pnpm test:web` passed. Final `pnpm test:integration` passed 51 Node
  tests and 1 live React test (includes the focused test) over real HTTP,
  PostgreSQL, RabbitMQ and Temporal. Zero final failures or skips.
- Hosted CI was not run. Delivery risk remains high through M10 review,
  sharing, Compose web startup and Playwright, then M15–M16 hardening and
  submission. No scope changes.

## M09 follow-up — 2026-12-20 — Frontend internationalization verified

- User requested French and English JSON catalogs, browser defaults and
  permanent architecture and agent guidance before M10. Used typed imports
  and native Intl without new dependencies. First supported preference wins,
  with English fallback on reload. Meeting content and Paris time are preserved.
- Diff review caught two partial substitutions in the extraction heading
  and meeting error. Replaced both with complete messages before testing.
- `pnpm exec vitest run apps/web/src` passed 6 focused tests. `pnpm verify`
  passed 4 fixture checks, 71 Vitest tests including English UI, 1 asset check,
  type checks, lint, formatting and 7 builds. A Node check found all 53 messages
  per language in the production bundle. `pnpm test:integration` passed 51
  Node tests and 1 French React test using HTTP, PostgreSQL, RabbitMQ and
  Temporal. No failures or skips. Hosted CI and a new manual browser pass
  were not run. M10 and final delivery risks remain unchanged.

## M10 — 2026-12-20 — Gate passed, awaiting human acceptance

- Added bilingual evidence, corrections, approval/rejection, action status,
  My actions, activity and owner-only sharing. React Hook Form and Zod
  validate edits against the version captured on opening. Conflicts preserve
  unsaved text for copying. A private meeting-scoped tRPC lookup limits
  colleague choices to the viewer's organization. Existing server policies
  still decide each mutation. Switching viewers discards local forms.
- Compose serves the compiled app via Vite preview on loopback with a
  same-origin API proxy. Updated the demo instructions and CI. The first
  image export exhausted C: before startup. After the user freed space,
  restored separate Docker targets as requested and kept the web service.
- A live test edit needed formatting. During the cold build the fail-closed
  process test timed out (71/72 passed). The unchanged configuration suite
  passed 12/12 separately. Chrome timed out on my exact label selector for
  the assignee select. Switched to the accessible combobox role and name.
- `pnpm install --frozen-lockfile`, `pnpm data:inspect` and `pnpm verify`
  passed (4 fixture checks, 72 Vitest, 1 asset check, types, lint, formatting
  and 7 builds). Focused test counts overlap. Vite warned about bundle size
  (523 KB JS) and dependency directives.
- `pnpm test:integration` passed 52 Node tests and 1 French React test
  with real HTTP, PostgreSQL, RabbitMQ and Temporal. `pnpm test:e2e`
  passed 1 Chrome journey covering evidence, editing, a two-tab conflict,
  approval, completion, My actions, sharing, activity, restricted views,
  revocation and foreign-ID denial. Zero final failures or skips.
- `docker compose up --build --wait --wait-timeout 180` on a fresh project
  passed on the default ports. Init exited 0, all six services were healthy,
  worker `--check`, API readiness, deep links, CSP and the proxied directory
  passed. Removed isolated projects, volumes and locally built test images.
- Local synthetic demo only. An open recipient page needs a refetch to
  reflect revocation. Hosted CI was not run. Delivery risk remains high
  for M11–M14 extraction and M15–M16 hardening and submission. No scope
  deferrals or access-policy changes.

## M11 — 2026-12-20 — Gate passed, awaiting human acceptance

- Reused the fixture parser, persisted run fields and ExtractionChunk table.
  Added versioned limits, compact turn/speaker IDs, a pluggable token counter,
  strict Zod validation, source and speaker resolution, exact deduplication
  and grouping of conflicting facts. Used the architecture's stable JSON
  serializer with Node SHA-256. No new workflow engine or provider SDK.
- PostgreSQL reserves each call under a short run lock. Unknown outcomes
  keep the reservation. Temporal retries reuse only validated, exact matches.
  Exhaustion is terminal and bilingual. Only finalization publishes drafts.
- Type checking caught incorrect date narrowing and a duplicate variable.
  My first PostgreSQL tests reused one meeting across active runs, failing
  four cases at setup. Assigned distinct fixtures without changing constraints.
- `pnpm install --frozen-lockfile`, `pnpm data:inspect` and `pnpm test:extraction`
  passed (9 unit and 19 integration checks, overlapping the full gates).
  All 1,435 turns survived. Eleven meetings fit one request. The simulated
  m-004 interruption took 15 attempts for 14 chunks, reusing six on retry.
  The five-meeting baseline checks references and assignments only.
- `pnpm verify` passed (4 fixture checks, 80 Vitest, 1 asset check, types,
  lint, formatting, 7 builds). Vite retained its bundle-size warning.
  `pnpm test:integration` passed 61 Node checks and 1 French live React
  test using HTTP, PostgreSQL, RabbitMQ and Temporal. `pnpm test:e2e`
  passed 1 Chrome journey on a fresh Compose build. No final failures or skips.
- UTF-8 bytes are simulator estimates. No live model, cost or semantic
  quality claims. An individual turn too large to fit fails intact. Hosted
  CI was not run. Delivery risk remains high through M12–M14 and the final
  M15–M16 gates. No approved scope changes.

## M12 — 2026-12-20 — Gate passed, awaiting human acceptance

- Added GIN expression indexes and parameterized tRPC search. CASL scopes
  meetings and SQL rechecks current grants before counting and ranking.
  French and English UI filters use Paris dates and cancellable Lodash
  debounce. PostgreSQL `simple` retains both languages' stop words.
  Accents and inflections matter.
- Bound read-only evidence tools to private meeting access. Per binding,
  allow three calls, five segments per call and 2,048 serialized bytes
  total as a conservative estimate. No persistent model budget or live
  provider added. Full simulator coverage remains independent of retrieval.
- `pnpm install --frozen-lockfile` and `pnpm data:inspect` passed. The first
  `pnpm test:search` exposed a missing request ID during a database outage.
  Resolving identity inside protected middleware kept the request context
  available. All 6 checks passed on rerun. Formatted three test edits
  flagged by lint. `pnpm verify` passed 4 fixture checks, 81 Vitest tests,
  1 web asset check, types, lint, formatting and 7 builds. Vite still
  warns about bundle size.
- `pnpm test:integration` passed 67 Node checks and 1 French live React
  test over HTTP, PostgreSQL, RabbitMQ and Temporal. My first Playwright
  locator timed out on the meeting selector. Using exact combobox names
  fixed the test. `pnpm test:e2e` passed 1 Chrome journey on a fresh
  Compose stack, including approved-only search and revocation. No final
  failures or skips. Hosted CI was not run.
- No scope changes. Delivery risk remains high with M13–M14 and the
  M15–M16 hardening and submission gates still ahead.

## M13 — 2026-12-21 — Gate passed, awaiting human acceptance

- Added the approved LangChain OpenAI adapter behind `MeetingExtractor`,
  local o200k tokenization, versioned compact structured output, shared
  evidence input schemas and optional cache hints. Server configuration
  selects the profile. Only the worker gets model IDs and credentials.
  Compose stays simulated. No live calls, tool loop or escalation.
- The worker pins the model and prefix fingerprint, reserves schema and
  output capacity, and accounts for reported cached input once. Provider
  calls time out after 7 seconds. Temporal owns retries with heartbeats
  during chunk processing. Mismatched workers fail closed.
- I initially assumed the SDK would return usage after malformed JSON,
  truncation or filtering. Three fake tests exposed earlier parser errors.
  These failures retain the full reservation and expose a safe error.
  Fixed TypeScript narrowing and a browser-only test type. All 9 adapter
  tests passed. A formatting command initially joined paths into one
  argument and was rerun with individual paths.
- `pnpm install --frozen-lockfile`, `pnpm data:inspect` and
  `pnpm test:extraction` passed (18 unit and 21 integration checks,
  overlapping the full gates). The fake HTTP transport exercised the real
  LangChain and OpenAI clients. A truncated attempt followed by a Temporal
  retry produced one validated draft. A pending simulation made zero
  provider requests. `pnpm verify` passed 97 Vitest tests, 4 fixture
  checks, 1 asset check, types, lint, formatting and 7 builds. Vite still
  warns about bundle size.
- `pnpm test:integration` passed 69 Node checks and 1 French React test
  using HTTP, PostgreSQL, RabbitMQ and Temporal. `pnpm test:e2e` passed
  1 Chrome journey on a fresh Compose build. No final failures or skips.
  Hosted CI and live OpenAI were not run. Provider availability, costs,
  latency, quality and cache savings remain unmeasured.
- Delivery risk remains high with M14 and the final M15–M16 gates ahead
  of the noon Paris deadline. No scope changes.

## M14 — 2026-12-21 — Gate passed, awaiting human acceptance

- Added bounded LangGraph routing inside the Temporal chunk Activity.
  PostgreSQL retains validated chunks, call reservations, selected models,
  reasons and usage across attempts. No graph checkpoint store. Initial
  extraction still covers every turn. No external tracing in either mode.
- Shared CASL and FTS through the database package. Recheck private access
  for retrieval and provider calls. Exact deduplication precedes same-title
  conflict review. A distinct optional model can confirm an existing fact
  or repair a chunk after two invalid primary outputs. Inconclusive reviews
  preserve both alternatives. New runs cap lookups at 3, retrieved tokens
  at 2,048 and second-model calls at 2 within the overall run budget.
- Review caught my initial use of a source position for retry accounting.
  Separate groups could share a retry slot. Keyed attempts by operation
  and index. The added zero-retry, three-conflict regression passed.
- Frozen install and `pnpm data:inspect` passed. `pnpm test:extraction`
  passed 18 unit and 33 integration checks before that extra regression.
  The focused semantic suite then passed 12 checks against PostgreSQL
  and fake OpenAI HTTP responses. `pnpm verify` passed 98 Vitest tests,
  4 fixture checks, 1 asset check, types, lint, formatting and 7 builds.
  Vite still warns about bundle size.
- `pnpm test:integration` passed 82 Node checks and 1 French React test
  with HTTP, PostgreSQL, RabbitMQ and Temporal. One conflict crossed the
  full stack with fake primary and review models and produced one draft.
  `pnpm test:e2e` passed 1 Chrome journey on a fresh Compose build. Three
  worker probes logged ready but exceeded 10 seconds before the fourth
  succeeded. No timeout settings changed. No final failures or skips.
- Hosted CI and optional live benchmarks were not run. No measured quality
  or cost gains. Different titles are not compared. Cold-start timing and
  the remaining M15–M16 gates are delivery risks. No scope changes.

## M15 — 2026-12-21 — Gate passed, awaiting human acceptance

- Linked server request IDs to the outbox, workflow and Activity logs.
  Added private health and metrics listeners, process timings and retries,
  dependency checks, queue depth and PostgreSQL job and usage snapshots.
  Worker health now probes the running process. The optional Compose
  overlay provisions Prometheus and local viewer-only Grafana. No tracing
  or custom dashboards. Added per-process limits of 60 searches and 12
  extraction starts or retries per viewer per minute.
- Type checking caught my lost Fastify instance type and unchecked HTTP
  responses. Used a server decorator and parsed run status. The focused
  config, redaction and listener tests passed (4). Frozen install and
  `pnpm data:inspect` passed. `pnpm verify` passed 100 Vitest tests, 4
  fixture checks, 1 asset check, types, lint, formatting and 7 builds.
- First `pnpm test:integration` run passed 81 of 83 Node checks. Dispatcher
  publication timed out, also failing its parent and blocking the React
  step. Cause unconfirmed. Added an isolated readiness probe for startup
  (45 seconds) before the existing 15-second publication check.
- Full rerun passed 83 Node checks and 1 French React test over HTTP,
  PostgreSQL, RabbitMQ and Temporal with fake model HTTP responses.
  Dispatcher case took 14.84 seconds. TypeScript, focused ESLint and
  Prettier passed after the test change.
- `pnpm test:operations` passed twice, including the final extended test
  with both Prometheus targets reached through Grafana, private metrics,
  log canaries, rate limits, job timings, retry, broker and Temporal outage
  with durable enqueue and recovery, database outage and clean SIGTERM.
- `pnpm test:e2e` passed 1 Chrome journey on a fresh default Compose
  stack without monitoring. No final failures or skips. Gitleaks v8.24.3
  found no leaks in the 18 existing commits.
- Kept the agreed `prom-client` 15.1.3 despite its deprecation notice.
  Consider the successor separately. Aggregate scrapes scan run history
  and gauges can be stale during outages. Vite still warns on bundle size.
  No live provider calls or hosted CI run. Cold Docker builds and time
  remaining for M16 are delivery risks. No scope changes.

## M16 — 2026-12-21 — Local submission gate passed

- Shortened the README to the local start, role-switching demo, limitations
  and checks. Moved detailed instructions to RUNBOOK.md and corrected the
  monitoring command in ARCHITECTURE.md. Added DECISIONS.md, AI_USAGE.md
  and NEXT.md. All nine local Markdown links resolved.
- Extended repository checks to require the submission documents. Added
  clean migration, full import and simulated worker checks to Playwright.
  CI now runs the fixture report and allows 35 minutes for cold builds,
  isolated services and the browser. No application behavior changed.
- `pnpm install --frozen-lockfile` and `pnpm data:inspect` passed. Original
  16 files intact, 1,435 turns and the expected single invalid grant.
  `pnpm test:integration` passed 83 Node checks and 1 French React test
  with HTTP, PostgreSQL, RabbitMQ, Temporal and fake model HTTP responses.
  Reviewed all 19 existing commits. Gitleaks v8.24.3 found no leaks.
- `pnpm test:operations` passed 1 monitoring, outage, recovery and SIGTERM
  test with Grafana and Prometheus. `pnpm test:e2e` passed 1 Chrome
  journey on an isolated `docker compose up --build --wait` with fresh
  volumes. Verified migrations, 12 new meetings, 10 valid grants, simulated
  worker, evidence, edit conflict, approval, role changes, restricted
  search, revocation and cross-tenant denial. No monitoring required.
- Repeated `pnpm data:inspect` and `pnpm verify` after the final test and
  documentation changes. Passed 4 repository and fixture checks, 100
  Vitest tests, 1 production asset check, types, lint, formatting and all
  7 builds. No failed or skipped checks. No approved scope changes.
  Vite still warns about bundle size. Hosted CI and live providers were
  not run. Demo identities are local only. Submission remains with the
  candidate before noon Paris time.

## M16 follow-up — 2026-12-21 — Provider quota handling verified

- The local OpenAI trial failed three times on the first chunk. A separate
  request without meeting content confirmed HTTP 429 with depleted credit.
  The original generic run has no stored provider cause and remains unchanged.
- Classified structured billing rejections in the worker. Temporal ends the
  required model step immediately and can retry the failure write separately.
  The API exposes a safe code with French and English guidance. Manual
  retry preserves the cumulative ledger. Temporary throttling still retries.
  Optional conflict review stops on quota and retains valid alternatives.
- Focused type checking and 22 tests passed. The first integration run
  verified one quota call and manual recovery but failed a later scenario.
  I reused m-012 while my chunk-only fixture was still active. Its test
  now releases the active-run slot in teardown. No database rule changed.
- ESLint flagged my direct replacement of the SDK exception. A dedicated
  conversion function now returns only safe errors without carrying provider
  response bodies. `pnpm data:inspect` and `pnpm verify` passed 4 fixture
  checks, 105 Vitest tests, the asset check, types, lint and all 7 builds.
  A local Chrome check against mock responses confirmed both translations
  and exactly one retry on click. `pnpm test:integration` passed 85 Node
  checks and 1 French React test with real PostgreSQL, RabbitMQ and Temporal.
- `pnpm test:operations` passed the isolated outage and shutdown test.
  `pnpm test:e2e` passed the Chrome simulator journey. No final failures
  or skips. OpenAI responses were simulated for regression testing. No
  live re-extraction, deployment or hosted CI run. The existing Vite
  bundle warning remains. No schema migration or new dependency.

## M16 follow-up — 2026-12-21 — OpenAI setup and documentation verified

- Aligned the architecture with the shipped workflow, provider safeguards,
  usage accounting and remaining prompt evaluation gaps. Updated NEXT,
  README and the runbook. Added optional Compose settings, masked PowerShell
  and Bash prompts and a read-only m-004 usage report. The default stays
  simulated. No live project, provider credential or fixture was changed.
- Five launcher scenarios passed on PowerShell 5.1, PowerShell 7 and Git
  Bash on Windows with a Docker stand-in. I corrected a variable scope
  error in the PowerShell test harness. Checked 18 local documentation links.
- `pnpm data:inspect` and `pnpm verify` passed 4 fixture checks, 105 Vitest
  tests, the asset check, types, lint and 7 builds. `pnpm test:integration`
  passed 85 Node and 1 React test with PostgreSQL, RabbitMQ and Temporal.
  `pnpm test:operations` passed both checks including the real Docker
  worker mount with a synthetic secret and SQL execution on PostgreSQL.
  `pnpm test:e2e` passed the Chrome simulator journey. No final failures
  or skips. The Vite bundle warning remains. Native macOS, live model
  inference and hosted CI were not exercised.

## M16 follow-up — 2026-12-21 — UUID migration verified in isolation

- At the user's request, organizations, users and meetings now use UUIDv4
  keys. Preserve source IDs separately and scope import uniqueness by
  source system and, for meetings and users, organization. Updated API
  contracts, browser navigation, m-004 reporting, guides and coding rules.
  Slugs remain optional future work in NEXT.
- Tested a populated pre-upgrade schema, rollback on active extraction,
  foreign keys, structured assignment references, audit targets, unchanged
  free text and restoration of history protections. Reimport keeps UUIDs,
  human edits and revoked grants. Existing bookmarks require replacement.
- The first format command combined paths into one argument. Retried with
  separate paths. Type checking caught missing provenance on my CASL test
  fixture. Added both fields and repeated the checks.
- `pnpm data:inspect` and `pnpm verify` passed 4 fixture checks, 105 Vitest
  tests, the asset check, types, lint and 7 builds. Checked 21 local links.
  `pnpm test:integration` passed 87 Node tests and 1 React test against
  PostgreSQL, RabbitMQ and Temporal. `pnpm test:operations` passed 2 Docker
  checks. `pnpm test:e2e` passed 1 Chrome journey including the UUID route.
  No final failures or skips. Vite still warns about bundle size. No hosted
  CI, live inference or migration of the user's running project.

## M16 follow-up — 2026-12-21 — Reviewer guide and extraction visibility verified

- Added the bilingual simulator and OpenAI notices, including a warning
  before paid extraction. Owners and participants can request terminal
  run details by meeting, run and generation. The panel separates simulator
  estimates from provider reports, flags incomplete totals and counts
  cached input once. Shared recipients receive neither mode nor statistics.
- Added the README diagram, five-minute guide and simulator baseline.
  Checked 27 relative links and verified five rows against fixture owners
  and baseline counts. Included the requested NEXT estimates for supervised
  AI-assisted work. No dependency, schema or runtime profile changes.
- Focused TypeScript checks and 11 Vitest tests passed. `pnpm data:inspect`
  and `pnpm verify` passed 4 fixture checks, 107 Vitest tests, the asset
  privacy check, types, lint, formatting and 7 builds. `pnpm test:integration`
  passed 87 Node tests and 1 French React test with PostgreSQL, RabbitMQ
  and Temporal. `pnpm test:operations` passed 2 Docker checks.
  `pnpm test:e2e` passed the Chrome simulator journey, including statistics
  and recipient isolation. No failures or skips. OpenAI used a fake HTTP
  transport in tests. No paid calls or hosted CI. The Vite bundle warning
  remains. Live quality and cost are still unmeasured.

## M16 follow-up — 2026-12-21 — Bilingual prompt and backlog verified

- Versioned the OpenAI prompt as `extract-2` for language switches within
  and across turns. The compact schema and simulator are unchanged. Drain
  old runs before upgrading both services. A local Node comparison using
  `o200k_base` counted 86 then 112 system-message tokens, excluding schema,
  transport and transcript. This is a tokenizer count, not measured billing.
- The focused `m-006` test failed as expected before the change. After
  `pnpm build:packages`, all 14 tests in `provider.test.ts` passed. The
  fake HTTP transport verified all 28 turns, mixed-language context,
  bilingual results and evidence mapping. Live quality remains unverified.
- Added focused checks to AGENTS and deferred ideas to IDEA. Verified 32
  local links. `pnpm data:inspect` and `pnpm verify` passed 4 fixture
  checks, 108 Vitest tests, asset privacy, types, lint and all 7 builds.
- I overlapped Docker suites. During the first `pnpm test:integration`,
  the messaging environment missed its 90-second readiness deadline
  (77 passed, 1 failed, React did not start). The precise cause is unknown.
  The full isolated rerun passed 87 Node and 1 React test against real
  PostgreSQL, RabbitMQ and Temporal with unchanged timeouts. Both Docker
  checks in `pnpm test:operations` and the Chrome journey in `pnpm test:e2e`
  passed. No final failures or skips. Vite still warns about bundle size.
  No live inference, hosted CI, deployment or new submission archive.

## Post-submission — Manual action and decision creation (verified locally)

- Separate branch `codex/manual-item-creation` from the submitted `c759d3d`.
  Earlier review tests assumed an item already existed. The missed commitments
  in `m-004` and `m-006` exposed that gap. Owners and participants can now
  create a draft independently or cite one turn, in English or French.
- Made the extraction reference nullable. A manual item has no run and costs
  no tokens. Creation, optional evidence, first user revision and audit event
  commit together. Shared recipients see approved content only. Existing
  snapshots retain their extracted origin. Documented the workflow in the
  README, architecture and runbook.
- `node --import tsx --test tests/review.integration.ts` passed 10 checks.
  `pnpm data:inspect` and `pnpm verify` passed 4 fixture checks, 111 Vitest
  tests, asset privacy, types, lint, formatting and all 7 builds.
  `pnpm test:integration` passed 89 Node tests and 1 French React test
  using real HTTP, PostgreSQL, RabbitMQ and Temporal. `pnpm test:operations`
  passed both monitoring and recovery checks. `pnpm test:e2e` passed the
  Chrome journey, including manual drafts before and after extraction,
  evidence, reload and restricted sharing. No failed or skipped tests.
- No live model calls. Vite still warns about bundle size. Reviewers resolve
  overlapping suggestions manually. Reload before resubmitting if a save
  response is lost, since each create request produces a separate draft.

## Post-submission — GPT-6 Luna and live benchmark (validated)

- Based on the manual creation branch at 26a7fd0. Added the exact Luna ID,
  bounded Chat Completions with reasoning disabled and the optional OpenAI
  Compose default. Standard Compose still uses the simulator. No new packages.
- The focused Luna test reproduced the unsupported model rejection before
  implementation. After `pnpm data:inspect` and `pnpm build:packages`,
  `pnpm exec vitest run apps/worker/src/extraction/provider.test.ts apps/worker/src/config.test.ts`
  passed 41 tests with fake transport. Built and started the OpenAI override
  in seedext-luna after stopping seedext-openai without deleting volumes.
- Live Chrome via Playwright, HTTP, PostgreSQL, RabbitMQ, Temporal and OpenAI
  on five synthetic meetings. Four direct completions and one manual retry.
  The initial browser wait on m-004 expired before submission. Checked the DB
  and increased the local harness wait. Five invalid responses required all
  five repeat attempts on m-004. No partial publication. Read-only SQL and
  UI checks confirmed 66 sourced drafts and 62,868 reported tokens.
  See [benchmark](BENCHMARK.md) for costs and potential over-extraction.
- I ran verification alongside integration and the API process test hit
  its eight-second timeout (112/113). Isolated `pnpm verify` passed unchanged
  with 4 fixture checks, 113 Vitest tests, 1 asset check, types, lint,
  formatting and 7 builds. Vite still warns about bundle size.
  `pnpm test:integration` passed 89 Node and 1 React test.
  `pnpm test:operations` passed 2 tests. A transient Compose orphan warning
  cleared on teardown. `pnpm test:e2e` passed the Chrome journey.
  No final failures or skips. Regression suites made no paid calls.

## Post-submission — Validation diagnostics and m-004 rerun (validated)

- Persist the first safe rejection code per complete invalid call in the
  existing JSON ledger, log it after commit and count it by code in Prometheus.
  Updated the SQL report and runbook. No change to model, prompt, schema,
  acceptance, retries or budgets. Old rows remain readable without a code.
- New diagnostic tests initially failed. I had expected malformed JSON to reach
  the adapter, but the SDK can fail earlier. Kept the existing sanitized SDK
  failure test and tested schema violations separately. All 20 provider tests
  passed. Diff review caught missing metric and log emission in my first edit.
  Rebuilt and verified the compiled worker before the paid run.
- In a fresh seedext-luna-diag Compose project, Playwright through real HTTP,
  PostgreSQL, RabbitMQ, Temporal and OpenAI completed m-004 in 20.827 s.
  Five calls, 34,804 reported tokens, one automatic retry. Pino, the worker
  metrics endpoint and scripts/openai/m004.sql agreed on INVALID_DATE_FORMAT
  in block 1. No retrospective diagnosis of the original five failures.
  See [benchmark](BENCHMARK.md). Stopped diagnostics and restored seedext-luna.
- Fixed a readonly array type error in a new test. Two verification runs hit
  the unchanged API subprocess timeout (117/118). With VITEST_MAX_WORKERS=2,
  pnpm verify passed 118 Vitest, 4 dataset and 1 asset check, types, lint,
  formatting and 7 builds. pnpm test:integration passed 89 Node and 1 React
  test, including real DB persistence and diagnostic privacy with fake model
  responses. pnpm test:operations passed 2 and pnpm test:e2e passed 1 Chrome
  journey. No final failures or skips. Vite bundle warning remains. No test
  containers or volumes remained after the transient Compose orphan warning.

## Post-submission — Evidence-bound deadlines (validated)

- Versioned OpenAI as extract-3 / compact-v2. Require null in blocks without
  literal ISO dates. Clear malformed or uncited deadlines on otherwise valid
  actions before strict validation. Record only counts in the ledger, worker
  logs and Prometheus. No change to source, speaker, simulator or edit rules.
- The focused provider test first reproduced rejection of a whole block.
  Prettier caught a broken string and duplicate code in my scripted schema edit.
  Corrected both. pnpm build:packages and the provider suite passed 22 tests.
- One paid Chrome run in seedext-luna-dates used real HTTP, PostgreSQL,
  RabbitMQ, Temporal and GPT-6 Luna. All 4 calls valid, 27,403 tokens,
  14.250 s, 14 actions and 14 decisions. SQL, logs and metrics showed no
  date removals. Tested removal separately with fake responses. Compared all
  three runs in [BENCHMARK.md](BENCHMARK.md). Two likely missed commitments
  require review. Chunk boundaries changed and one run cannot establish recall.
  Restored seedext-luna with its six completed runs. Comparison projects stopped.
- VITEST_MAX_WORKERS=2 pnpm verify passed 120 Vitest tests, 4 fixture checks,
  1 web asset check, types, lint, formatting and all 7 builds. pnpm test:integration
  passed 89 Node and 1 React test. pnpm test:operations passed 2 and pnpm test:e2e
  passed 1 Chrome journey. No final failures or skips. Vite bundle warning
  persists. No regression containers or volumes remained after the Compose warning.

## Post-submission — Relative deadlines and m-004 reference (benchmark only)

- Versioned the OpenAI prompt as extract-4 to retain commitments when dates
  are uncertain. Kept compact-v2 and literal-only validation. Updated the
  prompt assertion. Relative date calculation remains a proposal.
- Annotated 15 actions, 15 decisions and nine exclusions before the new run.
  Scored four saved runs via node scripts/openai/score-m004.mjs PROJECT
  using read-only PostgreSQL queries and one-to-one type and citation matches.
  This agent-authored reference needs independent review.
- Built and launched isolated Compose. One live Chrome extraction via HTTP,
  PostgreSQL, RabbitMQ, Temporal and Luna completed in 15.283 s, four calls,
  27,831 tokens, no retries. Both missed actions returned. Overall recall rose
  from 90% to 96.7% versus extract-3, precision fell from 96.4% to 74.4%.
  See [benchmark](BENCHMARK.md) for the extra drafts and limitations.
  Restored seedext-luna and stopped comparison projects.
- No automated tests or regression suites executed at the user's request.
  The live measurement does not establish a regression pass.

## D01 — French and English deadline resolution (validated)

- Added the standalone date-rules-1 worker module on codex/d01-relative-deadlines
  from 25c398a. Intl determines the meeting-local day. Calendar arithmetic
  uses UTC day labels and preserves uncertainty, intervals and contradictions.
  No new dependency, provider call, database change or production wiring.
- pnpm data:inspect passed. pnpm exec vitest run apps/worker/src/extraction/temporal-expression
  passed 47 tests, including all 15 m-004 action annotations. Repeated with
  TZ=Pacific/Auckland and TZ=America/Los_Angeles, 47/47 each. The compiled
  Node 24 worker also resolved the numbered Friday to 2026-10-16.
- Initial pnpm verify found three no-undef errors in my prior m-004 scorer.
  Added explicit Node imports without changing scoring. With VITEST_MAX_WORKERS=2,
  pnpm verify passed type checks, lint, formatting, 4 fixture checks, 167 Vitest
  tests, 1 web asset check and 7 builds. pnpm test:integration passed 89 Node
  and 1 React test using HTTP, PostgreSQL, RabbitMQ and Temporal. Model calls
  were simulated. pnpm test:operations passed 2 with Prometheus and Grafana.
  pnpm test:e2e passed 1 Chrome journey. No final failures or skips.
- Vite still warns about bundle size. No test containers or volumes remained
  after a temporary Compose orphan warning. The bounded grammar expects an
  isolated phrase. D02 needs the original offset or an explicit meeting zone.
  Business calendars, human confirmation and extraction integration remain out of scope.
