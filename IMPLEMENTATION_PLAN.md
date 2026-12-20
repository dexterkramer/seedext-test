# Seedext — Sequential Implementation Plan

**Deadline:** Monday, 21 December 2026, 12:00 noon (Europe/Paris).  
**Status:** planning; no implementation milestone is complete yet. The dataset has been inspected manually, and the design is documented in `ARCHITECTURE.md`.  
**Method:** one focused, standalone increment at a time. The exercise suggests 4–6 hours of work; the actual deadline has more room, but prioritization and a finished vertical slice remain essential.

## Working agreement

**Guiding approach:** be ambitious in the architecture's direction, conservative in each delivery increment. Demonstrate value and verify responsibility boundaries before increasing complexity. A production-minded design should make future changes easier without requiring the exercise to implement a complete production platform. The human owns each scope decision and acceptance; coding agents help execute and critically examine the agreed work.

1. Select the next milestone explicitly. Read its scope, prerequisites and acceptance gate; do not begin later milestones in parallel or opportunistically implement unrelated features.
2. Each milestone must be independently reviewable on top of the last verified milestone. Use a minimal stub, test double or simulator to verify its interfaces before adding another service. An increment need not deliver the full application by itself, but it must leave the repository buildable and its relevant behavior testable.
3. Implement within the milestone's scope; run its specific tests and the existing verification gate. Record actual commands, results, limitations and any real AI-agent mistakes/corrections. Never mark a milestone complete based on a claimed but unexecuted test.
4. Review the diff, obtain agreement on any changed architectural assumptions, then create a genuine incremental Git commit at the agreed checkpoint. Proposed commit messages below are suggestions, not existing history. No squash, fabricated commits or rewriting history.
5. If a technology blocks progress, report the blocker and solve it in the current milestone. Do not start multiple unfinished subsystems. If necessary, reduce optional polish or real-provider experiments, not security, correctness or the runnable demo.

### Execution loop for every milestone

| Stage | Expected outcome |
|---|---|
| Understand | State the problem, inspect only the relevant code/data, and identify existing behavior and assumptions. |
| Agree | Confirm the milestone's boundaries, acceptance tests and any consequential departure from the agreed architecture. |
| Implement | Make the smallest cohesive change; reuse deterministic utilities and established primitives before writing new infrastructure. |
| Demonstrate | Run the actual acceptance checks, exercise important failure cases, and inspect the resulting behavior. |
| Review and record | Show the diff, tests, limitations and trade-offs; obtain acceptance and create the agreed milestone commit. Record genuine agent mistakes as they happen. |

No stage is complete merely because code or documentation has been generated. No unverified optimization is presented as a measured improvement. If evidence invalidates an assumption, update the plan deliberately rather than silently expanding the milestone.

Maintain a concise `IMPLEMENTATION_LOG.md` from M00 onward. For every milestone record its status and actual scope, consequential decisions/deviations, files or behaviors changed, the commands/checks executed with actual pass/fail/skip results and real dependencies exercised, genuine agent mistakes and how they were identified/corrected (if any), and outstanding risks or next steps. Update the journal before milestone review; append corrections rather than inventing or rewriting historical results. Keep it free of private correspondence, credentials, transcript content, raw prompts and unnecessary personal data. It is a working evidence source for the required short delivery documents, not a substitute for them.

### Milestone overview

| ID | Standalone deliverable | Depends on | Priority |
|---|---|---|---|
| M00 | Repository setup, documentation and dataset inspection | — | Core |
| M01 | Monorepo scaffolding and basic build/test tooling | M00 | Core |
| M02 | Typed config, secrets, HTTP shell and baseline logging | M01 | Core |
| M03 | PostgreSQL, Prisma and validated fixture import | M02 | Core |
| M04 | Demo identity, CASL and authorized meeting API | M03 | Critical |
| M05 | Editable domain items, revisions, sharing and business audit | M04 | Critical |
| M06 | RabbitMQ integration-event transport and transactional outbox | M03 | Core |
| M07 | Temporal infrastructure and standalone test Workflow/Activity | M06 | Core |
| M08 | RabbitMQ → Temporal integration and simulated run lifecycle | M04–M07 | Critical |
| M09 | Frontend foundation and live meeting/extraction views | M08 | Critical |
| M10 | Frontend review, edit, sharing and activity; complete simulator journey | M05, M09 | Critical |
| M11 | Deterministic transcript pipeline, chunk artifact cache and execution budgets | M10 | Core |
| M12 | PostgreSQL FTS, authorized evidence/search tools and search UI | M11 | Core |
| M13 | LangChain provider adapter, compact schemas, prompts and usage | M11 | Core |
| M14 | LangGraph semantic orchestration, routing and retrieval integration | M12–M13 | Core |
| M15 | Operational metrics, hardening and optional monitoring | M10; M11–M14 if delivered | Critical |
| M16 | End-to-end verification, delivery documents and submission readiness | M15 | Critical |

Execute this table in ID order by default, even when a milestone's technical prerequisites would allow earlier work. M08 proves the asynchronous backend, M10 proves the complete user-facing simulator journey, and M14 adds the planned AI optimizations to that already working product. The core path always uses the simulator without paid provider keys. Only an explicit, human-approved scope reduction may skip an optional/advanced milestone; never skip its tests while claiming its functionality is delivered. In such a case preserve M10 and proceed to M15–M16 with the actual delivered scope.

## Mandatory automated tests by milestone

Implement the following tests in the milestone that introduces the behavior, not at M16. Each gate includes the new automated tests plus the previously introduced regression tests. M00 uses repeatable read-only setup/fixture checks before a test framework exists. Test the actual communication protocol whenever two services are integrated, with isolated infrastructure; mock an external LLM, not internal communication. Identify the tests before writing the feature, store them in the repository, and demonstrate their actual results. Do not mark the milestone complete on a mock-only proof when a real boundary test is required.

| ID | Tests to implement and execute in this milestone |
|---|---|
| M00 | Read-only reproducible fixture integrity/hash, expected inventory, fixture consistency and repository setup checks. Preserve the source data in `seedext-exercice-data/`; introduce the automated fixture inspector once scaffolding permits. |
| M01 | Smoke tests for package imports, minimal web/API/worker entry points and shared contracts; verify the lockfile, build, typecheck and test runner from a clean install. |
| M02 | Unit tests for valid/invalid config and secret sources/redaction; real HTTP tests for health, minimal tRPC procedure, validation and security headers/rate limits. |
| M03 | Real PostgreSQL integration tests: migrations, seed counts, invalid cross-org grant, referential integrity, repeatable import, revoked-grant preservation and database readiness. |
| M04 | Actual protected tRPC HTTP API against PostgreSQL: authorized list/detail, known-ID denial, tenant isolation, shared-only DTO and no admin bypass; typed request/response contract checks. |
| M05 | Actual API/database integration: action/decision edit, concurrent stale-write conflict, revision/audit transaction, rollback, share/revoke and unauthorized mutation/assignment attempts. |
| M06 | Actual PostgreSQL outbox → RabbitMQ exchange/queue → stub consumer: publisher confirm, manual ACK/redelivery, invalid contract/dead-letter, duplicate event and temporary broker outage; committed outbox survives failure. |
| M07 | Real Temporal server/client/worker: deterministic Workflow ID, Activity success/failure, configured retry/timeout, duplicate initiation and worker restart/recovery, using fake Activity work. |
| M08 | Full real backend chain: tRPC HTTP → PostgreSQL/outbox → RabbitMQ → Temporal → Activities → PostgreSQL → tRPC read. Verify prompt HTTP return, persisted successful/failed state, ACK ordering, duplicate delivery, initiation failure/redelivery, broker outage/recovery and no duplicated items or overwrites. Replace M06's downstream stub with the real starter in this suite. |
| M09 | React component/hook tests plus browser/client smoke against actual HTTP API: navigation, extraction polling, failure state, identity switch and stale-cache cancellation. |
| M10 | Form/review/share/activity tests, actual HTTP client/API permission checks, and one Playwright end-to-end simulator journey: extract, edit, approve, share, switch viewer and verify revocation. Verify one-command simulator startup. |
| M11 | Pure extraction/normalization/schema/budget tests and real Temporal/worker/database tests for mid-run failure, artifact reuse, changed fingerprints, cumulative retry budgets and atomic finalization. |
| M12 | Actual PostgreSQL FTS plus scoped tRPC HTTP, search UI and tool integration tests: language/ranking, tenant scope, revoked shares, no private highlights/totals, stale-search cancellation and bounded tool results. |
| M13 | Adapter contract and structured-model-output tests with deterministic fake provider: malformed/truncated response, timeout, cache capabilities, stable prefix and usage; no paid calls in CI. |
| M14 | LangGraph branch tests with fake provider and real scoped database retrieval, plus actual Temporal/worker integration to prove bounded escalation, no-match, failures, budgets and successful finalization. |
| M15 | Integration tests for real dependency readiness/outages, graceful shutdown, correlation identifiers, metrics and redaction; confirm secrets/content do not leak. Run secret scanning. |
| M16 | Clean-stack startup smoke, all cumulative unit/contract/integration tests and the real-browser end-to-end test, CI verification and final regression report. |

### Test environment and communication acceptance

- Start real PostgreSQL, RabbitMQ and Temporal in an isolated test Compose project/profile as their milestones introduce them. Keep test-only DBs, queues, workflow IDs and task queues separate from the demo; never clear existing user volumes. Reuse shared fixture helpers and the actual production message schemas. Use bounded readiness/polling (not fixed sleeps) and safe cleanup.
- Proposed commands: `pnpm test` for fast tests, `pnpm test:integration` for real infrastructure, `pnpm test:e2e` for the one browser smoke test, and `pnpm verify` for the cumulative gate. Introduce and document actual commands as needed; CI executes the required suites. Tests must run without real provider secrets.
- Boundary assertions must check both sides of the contract (payload and observable outcome), not just mock call counts. Include invalid inputs, permission denial and meaningful recovery/failure cases. For asynchronous flows explicitly verify ACK timing, durable state, retry, duplicate delivery and idempotent business effects.
- Report test files added, command, real dependencies exercised, pass/fail/skip counts and relevant limitations at every milestone. A required failing, skipped or unexecuted test is an open gate. Keep coverage proportional to risk, especially authorization, data integrity and inter-service communication.

## M00 — Repository, reference docs and dataset inspection

**Scope:** identify the target repository; initialize Git if needed; locate the approved architecture, agent rules and this plan in its root. Read the recruitment email (`RECRUITMENT_EMAIL.md`) and the provided README (`readme.me`, or its actual filename) in the existing root `seedext-exercice-data/` directory. Preserve that dataset in place; do not download, copy, rename or modify it unnecessarily. Keep private recruitment correspondence local and excluded from Git and any submitted archive. Create `IMPLEMENTATION_LOG.md` to record the initial inventory, decisions, checks and review. Add a small deterministic `data:inspect` script (or equivalent) once scaffolding permits it, and record a compact pre-implementation inventory now.

**Do not:** install application dependencies, define speculative table schemas, or start infrastructure here.

**Gate:** target repository and data location are explicit; Git status is understood; source data is preserved; recruitment email is excluded from Git; implementation journal exists with the executed setup/inspection checks; dataset facts are reproduced or scheduled for M03. Confirm 2 organizations, 22 users, 12 meetings, 1,435 turns, one invalid cross-org share (`m-010` → `u-103`), external and anonymous speaker cases. Document initial data-model assumptions and actual agent instructions; report contradictions instead of assuming the expected counts are correct.

**Suggested commit:** `docs: establish exercise architecture and sequential implementation plan`

## M01 — Scaffolding and tooling

**Scope:** create the pnpm TypeScript monorepo; root scripts, TypeScript configs, lockfile, app/package directories, minimal React/Vite and Fastify/worker entry points, shared contracts skeleton, ESLint, Prettier, Vitest and basic CI structure. Use `tsx` for utilities. Start with a simple smoke test and builds.

**Do not:** implement PostgreSQL schema, business logic, RabbitMQ, Temporal or model SDKs. Do not install all application dependencies in one pass; add service-specific dependencies in their respective milestone.

**Gate:** clean lockfile install, typecheck, lint, test and build pass; minimal API/web/worker scaffold is independently runnable as appropriate; project scripts and workspace imports resolve.

**Suggested commit:** `chore: scaffold TypeScript monorepo and verification tooling`

## M02 — Configuration, secrets and API shell

**Scope:** per-app Zod configuration boundaries, `.env.example`, test configuration, `.gitignore`/`.dockerignore`, optional secret-file resolution, demo/simulated modes, Pino redaction, request correlation, Fastify/tRPC server shell, native liveness route and initial container build configuration. Add HTTP security headers and a coarse rate-limit policy; restrict CORS only if needed. Readiness gains dependency checks as services are introduced.

**Do not:** require real provider secrets or production authentication, or generate unrelated feature modules.

**Gate:** config tests reject invalid/missing conditional settings without leaking values; simulated mode starts without a key; non-demo startup fails closed without real authentication; web config is public-only; API health and a minimal tRPC procedure can be exercised independently.

**Suggested commit:** `feat: add typed runtime configuration and secure API bootstrap`

## M03 — PostgreSQL, Prisma and fixture ingestion

**Scope:** add PostgreSQL Compose service, dedicated application database, Prisma schema and checked-in migrations for core identity/meeting/participant/transcript/share/item/revision/audit/extraction artifact entities. Add compact inspection/import scripts using the real JSON structure. Preserve stable segment IDs and exact utterances, external participants, anonymous labels and bilingual content. Enforce same-organization foreign-key/data invariants. Reject and report the invalid imported share; seed initial valid grants once, without resurrecting revoked shares on restart.

**Do not:** implement provider extraction, live API authorization, FTS ranking, broker or workflow runtime.

**Gate:** database starts and migrates; data import returns 2 organizations, 22 users, 12 meetings and 1,435 turns with 10 valid grants/1 rejected cross-org grant; second import preserves modifications and revoked grants; tests cover invalid references and participant/source mapping. API readiness now verifies PostgreSQL.

**Suggested commit:** `feat: add relational persistence and validated fixture import`

## M04 — Identity, CASL and authorized meeting API

**Scope:** server-resolved demo identity, typed tRPC context, CASL policy factory and explicit tenant-scoped Prisma repository helpers. Expose demo users, viewer context, meeting list/detail, participant transcript and owner/participant activity permissions. Introduce explicit shared-only DTO versus owner/participant DTO. Test existing read paths through real tRPC transport.

**Do not:** add real authentication, global admin content bypass, frontend permissions as authority, or extraction processing.

**Gate:** participants can access authorized content; same-org nonparticipants and foreign-org users cannot access known IDs or lists; `u-103` cannot access `m-010`; valid shared recipients never receive private transcript/evidence; private HR content is not visible merely because a user is an admin. Run the planned `test:auth` / API integration gate.

**Suggested commit:** `feat: enforce tenant and meeting authorization with CASL`

## M05 — Business entities, corrections, versioning, sharing and audit

**Scope:** implement action/decision services, discriminated item contracts, expected-version writes, review/approval/rejection and action completion; resolved account assignee or external/unresolved label. Add revision and audit records in the same transaction. Owner-only share management, approved-result-only live shares, revocation, My actions and Activity queries. Use deterministic test fixtures for items to exercise all behavior before real extraction exists.

**Do not:** build the LLM pipeline, frontend screens yet, or let audit logging become an asynchronous substitute for atomic business transactions.

**Gate:** corrections and stale-version conflicts work; revision/audit are atomic; share recipient sees approved results only; non-owner share attempts and cross-org grants/assignments fail; revocation immediately removes access; user cannot change another tenant's items by known ID; assignee labels do not fabricate accounts.

**Suggested commit:** `feat: implement reviewable items, secure sharing and transactional audit`

## M06 — RabbitMQ transport and outbox

**Scope:** add RabbitMQ Compose service and `amqplib` module, durable integration-event exchange/queue, publisher confirms, manual acknowledgements, explicit correlation/run-ID/generation message schema, bounded starter retry/backoff and invalid-event dead-letter handling. Implement minimal dispatcher for application `OutboxMessage` rows. Verify transport using a test consumer/stub workflow starter.

**Do not:** start Temporal yet, process chunks through RabbitMQ, place transcripts or secrets in messages, or create a second job scheduler.

**Gate:** integration test demonstrates durable publication, confirmed outbox transition, invalid-message handling and duplicate delivery tolerance. Publication failure does not lose the event; only identifiers appear in payloads. Worker connectivity check now includes RabbitMQ.

**Suggested commit:** `feat: add RabbitMQ integration events and transactional outbox`

## M07 — Temporal infrastructure and isolated workflow

**Scope:** add Temporal service with its own persistence database and readiness, Temporal TypeScript SDK, worker/task queue and a tiny deterministic workflow calling one or two fake Activities. Isolate workflow definition imports from external I/O. Configure bounded Activity retries/timeouts and graceful worker shutdown. Optional local Temporal UI for debugging; no public exposure requirement.

**Do not:** link the RabbitMQ consumer to the actual extraction workflow yet, use LangChain/LangGraph, or put raw transcripts/results in Temporal history. No business data stored in Temporal's internal database.

**Gate:** an automated real Temporal server/client/worker integration test starts and completes the standalone workflow, handles a transient fake Activity failure through Temporal retry, demonstrates stable workflow ID behavior and verifies worker restart/recovery. Config/readiness explicitly handles Temporal.

**Suggested commit:** `feat: establish Temporal durable workflow runtime`

## M08 — Integration bridge and simulated extraction lifecycle

**Scope:** tRPC extraction request creates a database run/audit/outbox transaction; RabbitMQ event consumer starts deterministic Temporal Workflow ID for run/execution generation, ACKs when initiation is confirmed, and does not start duplicates. Temporal workflow contains preparation, simulated extraction, consolidation and finalization Activities. Update business-visible run status/progress in PostgreSQL; commit initial items/revisions/audit idempotently. Use a deterministic simulator, with a controllable success/failure mode.

**Do not:** implement advanced LLM tools, prompt caching, full text search or semantic merging. RabbitMQ is integration transport; Temporal is the only durable scheduler. The API does not require broker or Temporal credentials.

**Gate:** an authorized request returns promptly, reaches processing/completed asynchronously, exposes real persisted results after refresh through API, failure becomes visible, duplicate events do not duplicate workflows/items, broker outage does not lose a committed request. A terminal retry uses an intentional execution generation under policy rather than silently replacing corrected items.

**Suggested commit:** `feat: connect extraction requests to Temporal through RabbitMQ`

## M09 — Frontend foundation and live read/extraction flow

**Scope:** React Router, tRPC/TanStack Query, Zustand client-only store, Tailwind/shadcn/ui, Lucide, Sonner, shared layout, demo viewer selector, authorized meeting list/detail and extraction start/progress/error states. Ensure identity-scoped query keys and cancel/clear private state on identity switch. Use the actual backend, not hardcoded meeting data.

**Do not:** build every editing/sharing/search screen yet, persist private Zustand state, or duplicate remote data into client stores.

**Gate:** browser can select users, navigate only authorized meetings, start extraction, continue navigating, refresh and see progress/results/failure; switching identity cannot show stale private data; basic frontend tests and build pass.

**Suggested commit:** `feat: build meeting workspace and asynchronous extraction UI`

## M10 — Frontend collaborative review and complete simulator journey

**Scope:** actions/decisions with source evidence when permitted, React Hook Form + Zod corrections, review/approval/rejection and action completion, conflict handling, owner-only sharing/revocation, recipient read-only view, My actions and activity feed. Show external/unresolved assignee labels honestly. Use the actual simulator/backend from M08; ensure the default Docker Compose command runs the complete app without paid credentials. Add the focused real-browser simulator smoke test and concise runnable startup/demo instructions now. Cross-meeting full-text search UI belongs to M12; simple list filters may remain local where appropriate.

**Do not:** rely on the UI for authorization, implement FTS/LangChain/LangGraph early or add unrelated feature polish. No private localStorage persistence.

**Gate:** core user journey works through the real UI: owner extracts, edits and approves, shares, recipient views only allowed results, revocation removes access; stale edit conflict is visible; cross-tenant known-ID attempt remains denied. Activity respects permission scope; forms, identity-switch and real-browser simulator tests pass. One-command startup is verified. This is the first potentially deliverable product checkpoint; final hardening and submission checks still apply.

**Suggested commit:** `feat: deliver review, correction, sharing and simulator user journey`

## M11 — Deterministic extraction core and budgets

**Scope:** parse/normalize exact turns, compact segment/speaker IDs, model-compatible token counter abstraction, single-pass/adaptive chunk plan with bounded overlap, compact Zod result schema and deterministic source/participant resolution. Persist exact fingerprint-matched validated chunk artifacts and cumulative per-run budget/usage. Implement exact deduplication and progressive candidate consolidation; test with simulator/fake provider, including a failure between chunks. Integrate with Temporal Activities, no custom leases/retry engine.

**Do not:** use lossy semantic compression, discard utterances via lexical prefiltering, or claim provider savings without measurement. Do not import external LLM SDK yet unless needed for a minimal tokenizer adapter; fake estimates must be labeled.

**Gate:** entire transcript coverage on all fixtures, especially `m-004`; external/anonymous speakers preserved; invalid/truncated outputs rejected; retry of failed middle chunk reuses completed exact-match artifacts; changed fingerprints cannot reuse stale data; budgets survive retries, cap actual/estimated usage, and never publish partial success. Baseline evaluation fixture and `test:extraction` work without API keys.

**Suggested commit:** `feat: persist resumable extraction artifacts and enforce token budgets`

## M12 — PostgreSQL FTS and scoped retrieval

**Scope:** checked-in GIN/`tsvector` migration(s), parameterized FTS/ranking queries, language handling, structured filters and authorization-aware `SearchService`. Add tRPC item/transcript search procedures and connect them to the M10 frontend with permission-aware results, selective Lodash debounce/cancellation and appropriate filters. TanStack Table is optional if it improves the actual lists. Implement bounded read-only logical tools to search current-meeting text or retrieve known segment IDs. At this stage the tools are callable/testable application functions, not a model-driven loop.

**Do not:** add Elasticsearch, a vector DB or broad cross-tenant search; do not replace comprehensive initial extraction with FTS.

**Gate:** relevant authorized text/structured results are returned through the real API and UI; shared recipients find approved items, never private transcript/snippets/totals; invalid `m-010` share and revoked permissions cannot be bypassed by FTS; tool inputs cannot override scope or limits; bilingual fixture is tested; identity switch cancels stale debounced searches. The M10 simulator journey continues to pass.

**Suggested commit:** `feat: add authorization-aware full-text search and evidence tools`

## M13 — LangChain provider interface

**Scope:** add the minimal LangChain model/provider adapter and structured-output integration behind `MeetingExtractor`, with typed tool schemas, versioned stable prompt prefix, compact candidate output, actual/estimated token usage reporting and provider capability flags. Configure primary and escalation model identifiers. Use a fake model first; optional real provider is explicitly configured and worker-only. Apply timeout/retry settings consistent with Temporal and cumulative budgets.

**Do not:** let the model execute uncontrolled tool loops, send sensitive prompts to tracing services, or build the full conditional workflow. No provider key required by default.

**Gate:** fake provider receives compact prompt/schema, returns validated structured candidates and reports usage; stable prefix and cache-handling hooks are reproducible; malformed/truncated output and unsupported caching degrade safely; optional real provider can be tested only if credentials are provided. Do not fabricate live cache discounts.

**Suggested commit:** `feat: introduce LangChain model adapter and structured prompt contracts`

## M14 — LangGraph bounded semantic orchestration

**Scope:** create a small conditional semantic graph used inside Temporal Activities: primary extraction → deterministic validation/resolution → targeted FTS retrieval if useful → bounded escalation on unresolved conflicts/schema failures → validated candidates. Progressive consolidation uses exact deduplication before grouping ambiguous candidates; track every call, retrieval budget and actual model usage. LangGraph is not a second durable cross-run orchestrator; no independent persistent checkpoint store. Temporal resumes Activities and PostgreSQL caches validated artifacts.

**Do not:** introduce autonomous agents, general shell/database tools, lossy semantic compression, unrestricted search or external observability. Do not call a second model for every candidate.

**Gate:** deterministic fake model exercises normal path, retrieval, escalation, no-match, invalid output and exhausted budget. Context and permission checks hold at every tool call. Whole workflow still runs end-to-end in simulation; optional real-provider benchmark compares baseline and optimized modes using measured quality/tokens/cost rather than assumptions.

**Suggested commit:** `feat: orchestrate bounded model routing and retrieval with LangGraph`

## M15 — Operational visibility and hardening

**Scope:** baseline Pino logging is already in place; finish request/workflow correlation, low-cardinality metrics for HTTP/tRPC, jobs, retries and, for delivered AI features, chunk-cache reuse, token counts, retrieval/escalation/budget outcomes; operational health checks and graceful shutdown. Include Gitleaks and secret/config tests. Add optional Prometheus/Grafana Compose profile and RabbitMQ/Temporal development observability only if it can be verified without blocking the default stack. If advanced milestones were explicitly deferred, do not instrument or claim nonexistent features.

**Do not:** duplicate the business audit trail in logs, expose sensitive operational endpoints publicly, create external tracing integrations or spend substantial time on dashboards before delivery.

**Gate:** health and metrics reflect healthy/failing dependencies; no private content/credential logs; API survives broker/Temporal outage where expected through persisted outbox; secret scan and config checks pass. Default Compose startup remains independent of optional monitoring.

**Suggested commit:** `feat: instrument service health, workflow metrics and security checks`

## M16 — Integration validation and submission

**Scope:** run clean `docker compose up --build` from a fresh checkout or isolated project/database/volume; verify migrations/import, one-command startup and simulator-only operation. Run quality gates, cross-tenant regression tests, real-service communication/async/retry/budget tests, frontend build and the focused Playwright smoke journey. Finish GitHub Actions and the required short `README.md`, `DECISIONS.md`, `AI_USAGE.md`, `NEXT.md` based on actual implementation/verification. Review Git history and prepare a concise demo path for the debrief.

**Do not:** rewrite history, fabricate agent errors/benchmarks/test results, destroy existing user data while checking clean startup, or add major features immediately before submission.

**Gate:** complete role-switching demo and fresh startup verified; no sensitive secrets in repo; all critical acceptance tests pass or any genuine blocker/limitation is explicitly disclosed; required deliverables are ready and Git history is present. Ensure final repository or archive with `.git` is ready **before Monday, 21 December 2026, 12:00 Europe/Paris**.

**Suggested commit:** `docs: finalize verified exercise deliverables and demo instructions`

## Deadline and scope management

Work toward a functioning simulated extraction backend by M08, then a secure complete end-to-end application by M10. M11–M14 extend that working product with deterministic token optimization, authorized FTS, LangChain and LangGraph. M15–M16 verify and finish the actual delivery. Aim to finish implementation well before Monday noon and retain a final verification/submission buffer. Milestone durations depend on environment setup and dependency compatibility; do not treat optimistic estimates as commitments.

| Delivery level | Priority |
|---|---|
| P0 — Mandatory deliverable | M00–M10 plus the applicable hardening and delivery checks in M15–M16: one-command runnable app, server-enforced authorization, asynchronous extraction with the simulator, human review/correction/sharing, persistence and critical tests. |
| P1 — Planned architecture value | M11–M14: improve deterministic token budgeting, scoped FTS, provider abstraction and bounded orchestration; deliver the agreed architecture if time permits. Keep any delivered real model path bounded and authorized. |
| P2 — Optional polish and experiments | Dashboards, complex grid UI, additional provider integrations, real-provider cost/quality benchmarks and cosmetic refinements. |

Check progress and forecast delivery risk after each milestone, particularly M08 and M10. If the deadline is threatened, propose specific deferrals with reasons, consequences and a safe remaining execution path; obtain the human's agreement before changing the sequence. Preserve the core demo, security, service communication tests, atomicity and recovery checks. M11–M14 should be exercised through the simulator/fakes even without real-provider credentials when delivered; real model experiments and semantic compression are not prerequisites (semantic compression remains explicitly excluded). Document any approved deferrals in the journal and final documents, remove or disable incomplete feature exposure, and never describe deferred milestones as implemented. Stop and report a blocker rather than masking failures or marking incomplete milestones complete.
