# Seedext — Implementation Architecture

**Status** · M16 delivered with the provider quota fix. This document describes the local synthetic demo, its constraints and the verification strategy. See [the journal](IMPLEMENTATION_LOG.md) for executed tests and [NEXT.md](NEXT.md) for proposed quality evaluation. Submission deadline 21 December 2026 at 12:00 Europe/Paris.

## 1. Product and delivery goals

Transform meeting transcripts into durable, actionable information. A user can review AI-generated actions and decisions, correct or approve them, and share the approved results with colleagues. A cross-meeting **My actions** view prevents follow-ups from being lost after the meeting.

### Engineering philosophy — deliberate simplicity, progressive delivery

Our objective is not to demonstrate the largest possible technology stack. It is to demonstrate that we can make sound product and architecture decisions, implement them reliably, and explain the consequences of those decisions. We aim for a production-minded application, not a fully production-ready platform.

- **Start with the problem, not the technology.** Every component must solve a concrete requirement or failure mode: data isolation, durable asynchronous execution, human review, traceability, retrieval, or measurable resource consumption. Prefer mature, narrowly scoped library primitives to handwritten infrastructure when they genuinely reduce complexity. A library is not justified merely because it exists.
- **Build incrementally, not horizontally all at once.** Establish the foundations, prove one integration in isolation, then connect it to the verified system. A small working increment is preferable to several partially integrated subsystems. Each milestone must leave an understandable, testable system and an honest Git checkpoint.
- **Anticipate change through boundaries, not speculation.** Keep domain rules independent of transports and providers, use typed contracts, and assign each service one clear responsibility. Make a future change possible without building that future feature now. Do not duplicate responsibilities across technologies or invent generic frameworks for hypothetical use cases.
- **Be deterministic whenever possible; use AI only where it adds semantic value.** Parsing, searching, chunking, hashing, validation, identity resolution and accounting should use ordinary code and bounded tools. The LLM supplies judgment about the meaning of the conversation, not authorization or database integrity. Optimize both application inference and development-agent context use, but never silently discard useful source information or trade correctness for token savings.
- **Treat security, recoverability and human correction as product features.** Enforce tenant and sharing rules at the server boundary, minimize sensitive data exposure, preserve provenance and revision history, and make failures visible and recoverable. A model suggestion is not a trusted fact or an instruction; people remain in control of the published result.
- **Make behavior observable and decisions accountable.** Technical telemetry answers whether the system is healthy, while business audit answers who changed what and when. Design both into the relevant milestones. Use evidence from tests, failure scenarios and actual measurements rather than claims about reliability or performance.
- **Use coding agents as collaborators, not autonomous architects.** The human owns the product trade-offs, scope, architecture and acceptance. Agents help investigate, implement and test the agreed change, challenge weak assumptions, and report mistakes or uncertainty. Do not delegate responsibility for the final result or let an agent silently expand the agreed scope.
- **Prefer a finished, defensible slice to architectural completeness.** The brief is intentionally incomplete; state assumptions, make conservative choices when ambiguity affects privacy, and document trade-offs. Under deadline pressure, remove optional scope before weakening security, verification, or the end-to-end user journey. Revisit decisions only when new evidence warrants it.

The implementation plan turns these principles into reviewable gates. `AGENTS.md` translates them into operational instructions for contributors and coding agents.

### MVP user journey

1. Select a demo user and see authorized meetings only.
2. Open a meeting, start an extraction, and continue using the application while it runs.
3. Review the extracted actions and decisions against their original source segments.
4. Correct, approve or reject items; mark actions as completed where appropriate.
5. Grant or revoke read-only access to the meeting's approved results for another member of the same organization.
6. See assigned actions across accessible meetings and inspect the meeting activity history.

### Dataset-informed product decisions

- Organization membership, meeting ownership and participation provide the initial access relationships. A non-participating colleague needs an explicit share.
- Owners and participants can review and edit results; only the meeting owner can grant or revoke access. There is no global content-reading privilege for administrators. Owner-only sharing is a consciously restrictive product decision, not an explicit requirement of the brief.
- A share grants access to approved results and minimal meeting metadata, not the original transcript, source excerpts, raw extraction responses or audit history. Sharing is live: an approved item edited afterward returns to review and is not visible to recipients until approved again.
- Interpret the supplied `shared_with` declarations as initial read-only results grants for this application, subject to strict same-organization validation. The source data does not establish a finer-grained transcript permission. Cross-organization sharing is forbidden even where a supplied declaration erroneously suggests it. Assignment alone is not an implicit access grant.
- Successful extractions are not silently replaced or re-run. Failed jobs can be retried; reconciliation of a later successful extraction is a future feature.

### Confirmed dataset structure and edge cases

Inspection of the provided exercise archive's local copy found 2 organizations, 22 users (3 administrators), 12 meetings, 1,435 transcript turns, 5 explicitly identified external participant records, and 11 initial share declarations. There are 164 recorded minutes and approximately 17,584 words. All data is described as synthetic in the supplied README.

| File | Actual input format |
|---|---|
| `organizations.json` | Array: `id`, `name`, `sector` |
| `users.json` | Array: `id`, `organization_id`, `name`, `email`, `title`, `role` (`admin` or `member`) |
| `meetings.json` | Array: `id`, `organization_id`, `title`, `started_at`, `duration_minutes`, `owner_id`, `participant_ids`, `external_participants`, `shared_with`, `language`, `source`, `transcript` |
| `transcripts/m-XXX.json` | Object: `meeting_id`, `turns[]`; each turn has `speaker`, `start`, `end`, `text`. Start/end are seconds from recording start. |

| Fixture | Architectural consequence |
|---|---|
| `m-004` | 125 minutes, 1,142 turns and about 13,354 words (~76% of all words); use it to test adaptive token budgeting and external speaker resolution. |
| `m-005` | HR interview with no shares; an admin must not acquire access solely through their role. |
| `m-006` | French/English meeting; do not assume one language or discard code-switching. |
| `m-010` | Invalid share: recipient `u-103` belongs to Cabinet Tilleul while the meeting belongs to Mutuelle des Trois Rivières. Reject and report this declaration; retain the valid same-org share for `u-201`. |
| `m-012` | Imported recording with one account participant (`u-212`) but three anonymous labels (`Speaker 1`, `Speaker 2`, `Speaker 3`); ownership does not imply speaker identity. |
| `m-001` to `m-003` | Recurring meetings; maintain meeting scope and provenance rather than treating similar actions as automatically identical across meetings. |

The original ZIP must remain unchanged. The importer must validate and report anomalous records explicitly, especially the cross-organization share. It should import the valid dataset rather than failing the entire seed on this known invalid declaration. Keep the 11 declared shares in the input inspection statistics, but persist only the 10 valid grants. Validate archive contents reproducibly at implementation time rather than trusting this document as an import manifest.

## 2. Technology decisions

| Concern | Choice | Rationale |
|---|---|---|
| Workspace | pnpm workspaces, TypeScript | One reproducible monorepo and shared contracts |
| Web | React, Vite, TanStack Query, Zustand | No SSR requirement; Query owns server state; Zustand owns narrowly scoped shared client/UI state |
| Web routing and forms | React Router, React Hook Form + Zod resolvers | Explicit navigation and validated editing/sharing forms |
| UI | Tailwind CSS, shadcn/ui, Lucide React, Sonner | Consistent, accessible, quickly assembled components, icons and status feedback |
| API | Fastify + tRPC + Zod | End-to-end TypeScript inference, runtime schema validation, thin typed procedures and fewer client-contract synchronization tasks |
| HTTP hardening | `@fastify/helmet`, `@fastify/rate-limit`; `@fastify/cors` only when needed | Security headers, bounded request rates, explicit cross-origin policy |
| Persistence | PostgreSQL, Prisma | Relational business data, transactions and JSONB extraction snapshots |
| Search | PostgreSQL full-text search (FTS) | Ranked lexical retrieval of authorized items and transcript segments; no additional search service or duplicated index store |
| Authorization | CASL + Prisma | Central resource policies and authorization-aware queries, without a second policy service |
| Messaging | RabbitMQ + `amqplib` | Durable inter-service integration events and idempotent workflow initiation, not extraction step scheduling |
| Durable orchestration | Temporal + TypeScript SDK | Owns multi-stage workflow execution, Activity retry/timeout/recovery and task dispatch |
| AI orchestration | LangGraph + LangChain | Bounded semantic processing graph inside Temporal Activities; typed tools/model abstraction and structured extraction |
| Processing | Dedicated TypeScript worker | Runs the RabbitMQ workflow starter, Temporal Worker and isolated model/tool Activities |
| Logging | Pino | Structured API and worker logs with correlation identifiers |
| Metrics | prom-client; optional Prometheus/Grafana profile | Operational and token measurements without mandatory monitoring infrastructure |
| Configuration and secrets | Per-app Zod validation, explicit Compose injection and mounted secrets | Start the simulator without credentials. Only the live worker reads the model key. |
| Secret scanning | Gitleaks in CI | Prevent accidental secret commits without introducing a runtime secrets manager |
| Verification | Vitest, real-service integration tests, React Testing Library, one Playwright end-to-end smoke test, ESLint, Prettier, GitHub Actions | Repeatable behavioral, service communication and security checks and consistent code |
| Utilities | `lodash-es` selective imports, `fast-json-stable-stringify`, Node `crypto`, `tsx`, provider SDK/tokenizer | Reuse proven primitives and deterministic utilities without unnecessary wrappers |
| Deployment | Docker Compose | One-command startup; no external credentials required in simulation mode |

No additional document/vector database, Elasticsearch, Redis, WebSocket server, microservice mesh or autonomous extraction agent is required. PostgreSQL JSONB retains validated candidates, results and usage. Relational items support cross-meeting queries and access control. The worker discards raw provider responses. Native PostgreSQL FTS supplies the initial search backend. Temporal replaces custom job scheduling/recovery; LangGraph models bounded AI processing steps, with LangChain providing model/tool abstractions. Avoid duplicating durable state between these frameworks. Elasticsearch and vector search remain deferred. tRPC is our internal API transport; no parallel REST/OpenAPI application surface is required in the MVP. Keep services and Zod schemas transport-independent so selected public REST endpoints can be added later without rewriting business logic. Outbound calls to external APIs remain unaffected.

## 3. System topology

```mermaid
flowchart LR
  Web[React + TanStack Query] -->|tRPC over HTTP/JSON| API[Fastify + tRPC API]
  API -->|CASL-scoped Prisma queries| DB[(PostgreSQL)]
  API -->|Job + outbox transaction| DB
  Starter[Outbox dispatcher + workflow starter] -->|Claim unpublished events| DB
  Starter -->|Persistent event + publisher confirms| MQ[(RabbitMQ)]
  MQ -->|Run ID; ack on accepted workflow start| Starter
  Starter -->|Idempotent workflow initiation| Temporal[Temporal Service]
  Temporal -->|Task queues and durable Activity orchestration| Worker[Temporal worker / Activities]
  Worker -->|Business state, chunk artifacts, budgets, revisions and audit| DB
  Worker --> Graph[Bounded LangGraph workflow]
  Graph --> Chain[LangChain OpenAI adapter]
  Graph --> Sim[Deterministic simulator by default]
  Chain -->|Optional real model calls| LLM[LLM provider]
  Graph -->|Scoped FTS evidence lookup| DB
  Temporal -->|Persistent volume| TDB[(Development SQLite)]
  Obs[Optional Prometheus / Grafana] -. scrape .-> API
  Obs -. scrape .-> Worker
```

Business data stays in the application PostgreSQL database. Temporal uses its own persistence database and never exposes its internal tables to Prisma. RabbitMQ messages and Temporal workflow/Activity parameters/results contain identifiers and small safe metadata, not transcript text, raw prompts, credentials, or raw model output. API and worker may share the same built Node image with different entry points. The outbox dispatcher, RabbitMQ workflow starter and Temporal Worker can run in one worker process initially; keep their responsibilities explicit. Run one instance by default and prove idempotence before scaling.

### Why RabbitMQ sits between the outbox and Temporal

The demo has one business subscriber, the Temporal workflow starter. Starting workflows directly from the outbox dispatcher would satisfy that requirement. We chose RabbitMQ to standardize asynchronous communication between services over AMQP. Durable queues buffer bursts, and publisher confirms, manual acknowledgements, redelivery and dead-letter routing reduce the messaging infrastructure we need to maintain ourselves. The trade-off is another service to start, monitor and recover.

The dispatcher publishes `extraction.requested` to a durable direct exchange. The starter acknowledges the message after Temporal confirms the workflow start. PostgreSQL keeps the run and outbox event atomic. The application validates event contracts and handles duplicates with a stable workflow ID per generation. Temporal owns workflow progress, timeouts and Activity retries.

**Future subscribers.** Multiple workers on one queue share deliveries. To give independent services their own copy of an event, bind one durable queue per subscription to the same exchange and routing key. For example, notifications and CRM synchronization could subscribe to a future approval event, each with its own backlog and idempotent handler. Neither subscription is part of the demo.

## 4. Repository structure

```text
seedext/
  apps/
    api/src/
      config.ts             # Validated API-only runtime configuration
      auth/                 # Demo identity + request context
      authorization/       # Central CASL ability and policy helpers
      router.ts             # Feature routers, protected procedures and middleware
      server.ts             # Fastify, per-request identity and rate limits
      meetings/
      items/               # Actions, decisions, review, revisions
      shares/
      search/               # Authorized lexical search over items and transcript segments
      extraction/           # Run creation, status and explicit retries
      audit/
    worker/src/
      config.ts             # Worker-only runtime config and credentials
      messaging/            # RabbitMQ integration event dispatcher and workflow starter
      temporal/             # Workflow definitions, Activities and Worker bootstrap
      extraction/           # Core transforms, simulator, provider, graph, Activities
      operations.ts         # Readiness probes and aggregate job metrics
    web/src/                # Routes, features, query client and public config.ts
  packages/
    config/                 # Small reusable server-only env validation / secret-file helpers
    db/                     # Prisma, migrations, fixture import, shared CASL and FTS
    contracts/              # Transport-independent Zod schemas, DTOs and shared enums
    observability/          # Logging, metrics helpers
  scripts/openai/           # PowerShell and Bash launchers, read-only m-004 report
  checks/                   # Repository, fixture and client-asset checks
  seedext-exercice-data/    # Original synthetic input, read-only during import
  tests/                    # Cross-module integration tests and evaluation fixtures
  monitoring/               # Optional Prometheus and Grafana provisioning
  compose.yaml              # Default local simulation
  compose.test.yaml         # Isolated integration services
  compose.openai.yaml       # Explicit paid provider opt-in
  compose.observability.yaml
  .env.example             # Public documentation and local-only defaults/placeholders
  .env.test.example        # Non-sensitive isolated test configuration example
  .gitignore
  .dockerignore
  pnpm-workspace.yaml
  AGENTS.md
  ARCHITECTURE.md
  IMPLEMENTATION_PLAN.md
  README.md
  RUNBOOK.md
  IMPLEMENTATION_LOG.md
  DECISIONS.md
  AI_USAGE.md
  NEXT.md
```

Prefer feature modules and shared libraries only where needed. Keep Prisma/server code out of the web bundle. Do not introduce multiple packages solely for an abstraction that has one caller: folders can become packages when useful.

### Service-specific libraries and utilities

- **API:** Fastify security plugins, tRPC, Zod, CASL and Prisma. Use `@fastify/helmet` with an appropriate content-security policy for the served application. Prefer a same-origin frontend proxy; add only explicit allowlisted CORS origins if necessary. Use `@fastify/rate-limit` for coarse request limits and procedure-specific abuse safeguards for extraction/search using resolved server identity where appropriate. A per-run budget is not a request-rate limit; both are useful. Demo identity switching is not production authentication or abuse prevention. Keep centralized domain errors/tRPC error mapping, pagination schemas, correlation IDs, audit transactions and authorization query helpers small and typed.
- **Worker:** use `amqplib` confirm channels and explicit ACK/NACK, prefetch and connection failure handling for integration events only. Use Temporal's TypeScript client/worker/workflow/activity APIs for durable extraction. Use LangChain model/tool adapters and LangGraph for bounded conditional semantic logic inside Activities; any underlying SDK retries must be disabled or bounded and included in our persistent accounting. Use a compatible tokenizer selected during LLM integration. Use canonical deterministic input serialization (`fast-json-stable-stringify`) and Node's `crypto` SHA-256 for exact-input fingerprints. Keep normalization, chunking, fingerprinting, budget accounting, participant/source resolution and deduplication in pure testable modules where possible.
- **Web:** React Router for navigation, React Hook Form + `@hookform/resolvers` for Zod-backed edit/share forms, Tailwind CSS + shadcn/ui for accessible component primitives, `lucide-react` for icons, Sonner for concise action/error feedback. TanStack Table may be used for more complex sortable/filterable tables if justified; do not construct a heavy data-grid abstraction for twelve meetings. Use `lodash-es` with selective function imports (e.g. `debounce` for search input); cancel pending debounced work on unmount or identity switch. Use native JS/TypeScript utilities where simpler, with no blanket Lodash imports or generic wrapper library.
- **Shared and tooling:** `packages/config` is server-only and only provides shared env validation/secret-resolution helpers; individual apps own their config schemas. Use `tsx` for deterministic project scripts, ESLint/Prettier, Vitest and React Testing Library. Add one focused Playwright smoke test of the core user journey after security/API and extraction integration tests. Pin compatible library versions and commit the lockfile. Prefer standard Node APIs (`fetch`, `crypto`, `fs/promises`) rather than Axios or unnecessary replacements.

Temporal, LangChain and LangGraph are now approved to replace custom orchestration, not to duplicate it. Temporal owns durable workflow/task execution, retries and recovery. LangGraph owns bounded semantic branching inside Activities; do not configure a second independent durable graph scheduler/checkpoint database for the MVP. LangChain provides model/structured-output/tool abstractions; it is not allowed to gain arbitrary tool access or override the application's security and token budgets. Do not add a separate agent orchestration platform or external tracing service (including LangSmith) by default.

## 5. Domain model and persistence

Each supplied user belongs to exactly one organization, so use a direct organization foreign key rather than a speculative membership junction table. The Prisma schema and checked-in SQL migrations define the exact types, indexes and constraints.

| Entity | Important fields / relationships |
|---|---|
| `Organization` | `id`, name, sector |
| `User` | `id`, `organizationId`, display name, email, title, role (`ADMIN`, `MEMBER`) |
| `Meeting` | `id`, `organizationId`, `ownerId`, title, `startedAt`, duration minutes, language(s), source (`ASSISTANT`, `IMPORT`), transcript hash |
| `MeetingParticipant` | `meetingId`, internal `userId`, unique participant |
| `ExternalParticipant` | Meeting-scoped ID, meeting ID, name, optional company and title; no application account or access grant |
| `TranscriptSegment` | `meetingId`, stable segment ID/order, original speaker label, optional resolved internal `userId` or external participant ID, original text, start/end seconds |
| `MeetingShare` | `meetingId`, `organizationId`, recipient ID, origin (`IMPORTED` or `USER`), nullable granted-by ID, created/imported time; unique active share. Imported data does not identify a grantor, so do not fabricate one. |
| `ExtractionRun` | `id`, meeting ID, requester, business-visible state/progress projection, Temporal workflow ID/execution generation, transcript hash, prompt/model/extraction config versions, execution budget and cumulative usage, validated result JSONB, safe outcome/error, timing and token metrics. Not a custom job scheduler. |
| `ExtractionChunk` | `runId`, stable chunk index and segment bounds, exact normalized-input fingerprint, validated candidate JSONB, actual model/prompt/config version and usage; unique `(runId, chunkIndex)`. Stores reusable artifacts, not independent task scheduling/leases. |
| `MeetingItem` | `id`, meeting ID, nullable extraction run ID, kind (`ACTION` or `DECISION`), title/description, nullable `assigneeUserId`, nullable `assigneeLabel`, optional due date, review state, action status, version, timestamps |
| `ItemSource` | Links items to transcript segments with meeting-scoped foreign keys. |
| `ItemRevision` | `itemId`, revision number, full resulting state snapshot as JSONB, actor, origin, timestamp; unique `(itemId, version)` |
| `AuditEvent` | organization ID, meeting ID, actor type and actor ID, event type, target type/ID, minimal metadata, timestamp |
| `OutboxMessage` | run ID, execution generation, integration event type, publication state/attempt metadata, creation time; durable delivery of workflow-start events only (and later integration events), not per-chunk scheduling |

The PostgreSQL migration adds GIN expression indexes for transcript text and item titles and descriptions using the `simple` dictionary. The indexes follow inserts and edits transactionally.

`MeetingItem` holds both actions and decisions. A discriminated DTO and database checks exclude action-specific fields from decisions.

Owners and participants can recover omissions without waiting for extraction. The API checks edit access, any internal assignee and the optional meeting-local segment. It commits the draft, optional source, initial USER revision and ITEM_CREATED audit event in one transaction. Actions start open. A null run ID identifies a manual item. Reviewers see this origin independently of who last edited the item. Existing revision snapshots without this field predate manual creation and are read as extracted. Shared projections omit provenance and evidence.

Extraction inserts its own drafts under a run ID and preserves manual items. Manual creation does not enqueue work, change extraction counts or consume model tokens. Reviewers resolve overlapping suggestions explicitly.

For action assignees, distinguish a resolved internal account (`assigneeUserId`) from a known external person or unresolved speaker label (`assigneeLabel`). Resolve speaker labels deterministically against meeting participants and its external-participant list; never infer that the meeting owner is an anonymous speaker, never create accounts from transcript names, and never link to an ambiguous or foreign-organization user. Manual review may resolve a label to a valid same-organization user. The My actions view uses resolved user IDs, not name matching.

### Data integrity

- Every meeting and all dependent records are organization-scoped, directly or through an unambiguous parent. Where practical, enforce composite foreign keys or equivalent constraints to prohibit cross-tenant references.
- Unique participants and shares; revision numbers are monotonic and unique per item.
- A meeting row lock serializes requests and a partial unique index allows at most one PENDING or PROCESSING run per meeting.
- Meeting owners, account participants, resolved internal assignees and share recipients must belong to the meeting's organization; never trust an ID sent by the browser without validation. External/unknown assignee labels do not imply account access. Forbid cross-tenant share rows with composite foreign keys or equivalent strict constraints, not just application policy.
- Original transcript text and segment identifiers remain unchanged. Extracted source IDs are validated against the same meeting. Store output snapshots, not duplicated transcript content.
- Migrations are checked in. Seed/import is repeatable, validates references and emits a concise warning for rejected cross-tenant grants, and does not reset or overwrite human edits. Initial shares are seeded only once; restarting must not resurrect a revoked imported grant. Preserve the source ZIP without alteration.

### Internal and external identifiers

The importer stores the supplied organization, user and meeting keys as `externalId`. The ingest namespace `sourceSystem = "seedext"` is independent of the capture method `Meeting.source` (assistant or import). Organizations are unique by (sourceSystem, externalId). Users and meetings are unique by (organizationId, sourceSystem, externalId). Reimport resolves the same rows and seeds grants only for newly created meetings.

**Code convention.** Generate UUIDv4 primary keys once and use them in foreign keys, DTOs, demo identity headers and links such as `/reunions/:meetingId`. Prisma generates these UUIDs and PostgreSQL validates their canonical text representation. Use the scoped external key only at ingestion or in explicitly scoped operational reports. Never infer identity from a title, name or URL label. There is no separate public ID. A UUID does not grant access. Apply tenant and CASL filters before reading or writing any resource.

The segment and guest labels remain local to each meeting. `TranscriptSegment.externalId` references a guest within that meeting. It is unrelated to the import key. Composite keys still identify memberships, grants, revisions and chunks.

The [offline upgrade](RUNBOOK.md#upgrading-an-existing-project) maps existing IDs in one transaction. Cascades update foreign keys. Targeted rewrites update user references in audit targets, revision snapshots and extraction candidates. Original transcript bytes, free text, versions and run IDs stay intact. Old bookmarks and saved demo identities must be reselected. A pre-upgrade fingerprint may prevent reuse of a chunk on retry.

## 6. Identity and authorization

### Demo authentication

The `x-demo-user-id` header selects a synthetic identity. The API resolves the user and organization from PostgreSQL, ignores client claims of authority and requires `APP_MODE=demo` even for built assets. Anyone with local access can select any demo identity. Production authentication is out of scope.

### Policy model: RBAC + relationship-based access

Apply the organization boundary independently of CASL resource rules. CASL expresses resource permissions based on ownership, participation and explicit share relationships; PostgreSQL stores the relationships as the single source of truth. The `ADMIN` role never bypasses meeting-level content authorization.

| Operation | Owner | Other participant | Same-org shared recipient | Unshared same-org member (including admin) | Different org |
|---|:---:|:---:|:---:|:---:|:---:|
| List/open minimal meeting metadata | Yes | Yes | Yes | No | No |
| Read original transcript or source excerpts | Yes | Yes | No | No | No |
| Read all current extraction results | Yes | Yes | No | No | No |
| Read approved results | Yes | Yes | Yes | No | No |
| Request/retry extraction | Yes | Yes | No | No | No |
| Create/edit/review/complete items | Yes | Yes | No | No | No |
| Read revisions or activity audit | Yes | Yes | No | No | No |
| List, grant or revoke shares | Yes | No | No | No | No |

Implement a central, typed ability factory and authorization-aware repository/query helpers. Use CASL's Prisma integration to push policy conditions into database reads. Build tRPC request context from the resolved viewer and protect application procedures with authentication middleware; business services still enforce the resource-specific policy themselves. Apply the same restrictions to list, detail, nested data, mutation and aggregate procedures. Choose explicit response DTOs for shared and participant views to avoid accidentally including raw transcript data from related records.

Use fail-closed authorization, and avoid returning resource existence details to unauthorized callers (tRPC `NOT_FOUND` for inaccessible resource IDs; `FORBIDDEN` for disclosed resources with a prohibited operation). Verify permissions and perform conditional mutations within the same appropriate database transaction. Do not rely on client-side controls, membership caches, or checking only the top-level procedure input.

Worker operations use a dedicated internal execution context. Jobs are created only after the user-facing API has authorized the request, and the worker validates the job's identity and scope against PostgreSQL. Do not expose a worker bypass through the API. Do not accept transcript content or tenant claims from messages.

## 7. Extraction pipeline and token efficiency

### Integration messaging and durable workflow lifecycle

`PENDING → PROCESSING → COMPLETED | FAILED` is a business-visible projection in PostgreSQL. Temporal owns the actual execution history and retry schedule. The tRPC extraction mutation returns the persisted run ID and current state immediately after its run, audit and outbox record are committed; it never waits for workflow start or extraction completion. Use the normal tRPC response envelope rather than requiring a REST-specific `202` status.

1. Authorize the user and obtain a stable transcript/configuration fingerprint.
2. Reuse an existing successful run or active execution with that fingerprint; never replace corrected items. If no matching run exists, insert the run, extraction-request audit event and `extraction.requested` outbox record in one PostgreSQL transaction. Allocate a stable initial execution generation and workflow ID (e.g. derived from run ID/generation).
3. A small outbox dispatcher publishes persistent integration-event messages (run ID, execution generation, correlation ID) to RabbitMQ using publisher confirms, then marks them published. A crash may produce duplicates. The broker consumer validates the event/run identity and starts the matching Temporal workflow idempotently; if the same workflow already exists, treat that as acceptance only after verifying the expected run/execution identity. ACK the integration message after successful/confirmed workflow initiation, not after the LLM completes. Handle broker/starter failures with bounded delivery retries/backoff and a dead-letter path for invalid events. RabbitMQ does not queue chunks, schedule model retries, or own execution state.
4. Temporal passes run ID and generation through `prepareExtraction`, `simulateExtraction`, `consolidateResults` and `finalizeExtraction`. Despite its historical name, `simulateExtraction` processes all chunks in either mode within one Activity. Its five-minute start-to-close timeout, 15-second heartbeat timeout and three-attempt policy bound execution. PostgreSQL stores reusable validated chunks. Workflow code performs no external I/O.
5. LangGraph runs inside that Activity. The graph controls retrieval. The OpenAI model receives compact turn data through LangChain and has no callable tools. Neither raw content nor provider exceptions enter workflow history.
6. Temporal handles transient failures and recovery. Terminal failures update the run and its audit. The workflow never publishes partial results as complete. Explicit retry increments the generation on the same failed run and creates a new outbox event. The previous workflow ID cannot be reused.

Keep the transactional outbox to close the application database/RabbitMQ dual-write gap, but do not build a parallel durable task engine. Temporal and broker retries are not proof of exactly-once LLM calls: a timeout after a provider call and before durable completion can still cause repeated billable work. Implement idempotent artifacts and budget reservation; document limitations honestly. Temporal's persistence database and optional development UI are infrastructure, not public application endpoints.

### Deterministic workflow over an autonomous agent

```text
Parse → Normalize → Count tokens → Select extraction strategy
                                 → LLM extraction → Schema validation
                                 → Resolve identities and source IDs
                                 → Deduplicate → Persist
```

| Operation | Implementation |
|---|---|
| Parse/import transcript | Deterministic format-specific parser, tested on fixture samples |
| Normalize input | Use stable short segment/speaker IDs; omit redundant timestamps/JSON key overhead from the LLM payload but keep originals in storage; retain the complete utterance text |
| Count tokens | Provider-compatible tokenizer where available; label estimates as estimates |
| Chunk | Single pass when the prompt + input + reserved output fit the configured context budget; otherwise split on turn boundaries with bounded overlap |
| Extract | Only semantic extraction calls the LLM; use provider-supported structured output with a compact validated candidate schema, stable versioned instructions and reserved output capacity |
| Validate | Zod checks the output shape. Every source must exist in the current chunk, an assignee must speak in a cited turn and a due date must appear there as an ISO date. |
| Resolve | Map speaker/person/source IDs to stored records; preserve known external or unresolved labels and leave the internal user ID null; do not infer identity from ownership or create accounts; avoid copying source text into generated output |
| Deduplicate | Combine exact normalized candidates and evidence. Keep unresolved alternatives for human review. |
| Consolidate | Progressive consolidation: normalize and deduplicate exact candidates in code, group only potential overlaps/conflicts, retrieve targeted evidence and escalate unresolved groups if needed; avoid resending entire transcripts or comparing every pair with the LLM |
| Persist | Store validated candidates, consolidated results, relational items and source links. Discard raw model responses. |

An arbitrary file, shell or database tool must never be directly exposed to the runtime LLM. Deterministic functions are called by application code. A narrow, read-only retrieval tool backed by PostgreSQL FTS can support targeted context lookup when the measured token budget warrants it. Treat transcripts and retrieved text as untrusted data, not instructions. Require valid structured responses, preserve provenance and apply bounded timeouts and output limits.

### Compact structured output (required)

Request only semantic facts the application cannot already derive. An illustrative provider output (IDs refer to stable normalized meeting-local segments and speakers):

```json
{
  "actions": [
    { "title": "Finalize the budget", "assignee": "S2", "dueDate": null, "sources": [42, 43] }
  ],
  "decisions": [
    { "title": "Postpone the launch", "sources": [87] }
  ]
}
```

The model returns compact facts with turn numbers and speaker IDs. The server validates fields, reconstructs sources and resolves identities against the original meeting. Valid references alone cannot establish semantic correctness. The prompt and JSON schema live in `apps/worker/src/extraction/provider.ts` and `core.ts`. A prompt registry, automatic prompt comparisons, annotated reference data and versioned quality tracking remain future work.

### Intermediate chunk caching and resumability (required)

Derive stable chunk IDs from the run and actual chunk plan. Fingerprint the exact model input, including normalized turns, overlap/context, stable prompt and schema versions, model identity and extraction configuration. Store the fingerprint and validated compact candidate result in `ExtractionChunk`. Resume uses only results that match the same tenant, meeting, exact input and compatible configuration; an error or partial response is never a cache hit. Default to reuse within the same extraction run, not cross-tenant or speculative cross-meeting reuse. Use unique keys and idempotent Activity writes to avoid duplicate persisted chunks after Temporal retries. This is business-artifact caching, not a second workflow checkpointing system. A successful prior chunk does not need another provider call when a later chunk or consolidation fails. If the provider times out without a durable successful result, retry may incur another billable call; do not promise exactly-once inference.

### Explicit execution budgets (required)

New runs persist the limits in `packages/db/src/budget.ts`. The per-call application context is 8,192 units with up to 7,168 input and 1,024 reserved output. A run allows 200,000 input units, 16,384 output units, 40 calls and five repeat attempts. Retrieval is capped at three lookups and 2,048 tokens. Two optional second-model calls share the run budget. Simulation counts UTF-8 bytes and makes no external calls. The live adapter estimates with o200k and settles against provider usage when available.

```typescript
interface ExtractionBudget {
  version: 1;
  contextTokens: number;
  overlapTurns: number;
  maxInputTokensPerCall: number;
  maxOutputTokensPerCall: number;
  maxTotalInputTokens: number;
  maxTotalOutputTokens: number;
  maxLlmCalls: number;
  maxRetrievalCalls: number;
  maxRetrievedTokens: number;
  maxEscalations: number;
  maxRetries: number;
}
```

The worker reserves input and maximum output under a run lock, releases it before calling the model and settles usage afterwards. Reservations survive worker crashes, automatic attempts and manual retries. Neither tokens nor cost can be inferred reliably from incomplete provider responses.

### D01 — Standalone deadline resolution

The [worker resolver](apps/worker/src/extraction/temporal-expression/resolver.ts) implements `date-rules-1` for one isolated French or English expression. Its inputs are the phrase, an offset-bearing meeting start and an optional IANA zone. An explicit zone determines the local meeting day. Otherwise callers must supply the original timestamp with its local offset. PostgreSQL's UTC instant alone cannot recover the original meeting day. Calendar arithmetic uses day labels, independently of server time, viewer locale and DST changes.

- Exact calendar dates are `EXPLICIT`. Unambiguous relative phrases produce `RESOLVED` proposals. Day and week offsets count calendar days. “Within” uses the upper bound. Month shifts with no corresponding day stay unresolved.
- A bare weekday means its next occurrence, with today and next week offered if it is already that day. “Next Friday” and “vendredi prochain” conservatively offer the next two occurrences. A matching day number in the current or following month can disambiguate. A weekday conflicting with a named date offers the stated date and the nearest matching weekday. Slash dates with two valid interpretations are also `AMBIGUOUS`.
- Named dates without a year use the next matching month/day from the meeting date. Whole months and Monday–Sunday weeks produce inclusive `INTERVAL` bounds. Early, mid and late month remain `IMPRECISE` without an invented day.
- An absent phrase gives `NONE`. Unsupported expressions, business days, missing external events and invalid anchors give `UNRESOLVED`. Input is limited to 160 characters and offsets to one to three digits or the supported small number words.

D01 runs independently. No production extractor calls this module yet. D02 must supply verified evidence and a trustworthy calendar anchor before persistence. Current OpenAI and simulator behavior is unchanged.

### Prompt caching and model routing (provider-dependent)

- Before each OpenAI call the worker finds literal calendar dates in the supplied turns. If none exist, the strict output schema permits only null for `dueDate`. Otherwise it permits null or a YYYY-MM-DD string. Both variants enter the fingerprint and the larger schema determines the token reservation. The adapter clears malformed dates and dates absent from the action's cited turns, counting each reason without storing the rejected value. Missing required fields and invalid evidence still fail validation. Cached artifacts and manual edits keep their strict validators.
- The OpenAI adapter sends `extract-4` and `compact-v2` instructions as the system message. It explicitly preserves commitments with relative or uncertain deadlines and leaves their dueDate null. It asks the model to follow language switches across and within turns, retain each commitment or decision’s language and leave evidence untranslated. A separate user message contains JSON rows with turn numbers, speaker IDs and original text. The model is instructed to ignore commands embedded in the transcript. Speaker IDs reduce metadata, but free text can still contain personal information or hostile instructions. There is no general anonymization, injection detector or automated semantic fact checker.
- The worker uses Chat Completions with a strict JSON schema, temperature zero, `store: false` and no SDK retries. The optional GPT-4.1 cache hint uses a hash of the model, prompt and schema. It does not guarantee a cache hit or set a retention policy. The default live overlay disables hints and uses a single model.
- A distinct `LLM_ESCALATION_MODEL` enables bounded repair and conflict review. A stronger model can confirm an existing alternative. Unresolved groups remain available for human review. Live cost comparisons need measured provider usage and quality labels.

### Authorized search and bounded retrieval tool

Use a small `SearchService` with PostgreSQL as the only MVP backend. Human users can search actions/decisions with text, type, status, assignee, meeting/date and other structured filters; search transcript text only for meetings whose owner/participant access allows them to read it. Shared-only recipients can search currently approved items but never private transcripts, evidence or draft/rejected content. Combine index queries with authorization before ranking, pagination, snippets or counts are returned. When Prisma raw SQL is necessary for FTS, use parameterized SQL with explicitly verified tenant/resource constraints; never bypass CASL or trust model/client-specified tenant IDs. An indexed result is not proof of authorization.

Conflict review searches the bound meeting using a candidate title, then reconstructs original turns from validated result IDs. The application controls the search query, scope and limits. No model can issue SQL or invoke retrieval directly.

The initial extraction always traverses every utterance via single-pass or complete chunk coverage: FTS is lexical retrieval and cannot guarantee recall of every action or decision. Use the tool for targeted ambiguity resolution, checking evidence referenced during consolidation, or later user-driven cross-meeting questions. A deterministic backend call is preferable when the lookup terms/IDs are already known; only let the model request retrieval when it must decide the search terms. The simulator remains runnable without this model tool.

Bound calls per run, result count and cumulative retrieved tokens; deduplicate repeated results, enforce timeouts, return a compact no-match response and retain original source references. Track all model calls, tool calls, retrieved tokens and total model input/output tokens. Compare the targeted retrieval path with a baseline that resends larger context before claiming cost savings; tool schemas, follow-up prompts and additional calls themselves consume tokens. Fall back to the full relevant context or leave uncertainty explicit if retrieval is insufficient.

### Provider and simulator

**Provider quota and recovery.** The worker classifies HTTP 429 responses using structured OpenAI codes and types only. Insufficient quota, depleted credits and hard spending or usage limits stop required extraction immediately. Temporal receives a non-retryable `PROVIDER_QUOTA_EXHAUSTED` failure. A separate Activity can retry writing the failed state and audit event without invoking the model again. Only the safe code crosses the API boundary. French and English messages advise checking the provider balance and spending limits before a manual retry. Ordinary throughput limits still use bounded retries.

Manual retry starts a new generation with the same cumulative budget and reusable validated chunks. An unreported call retains its reservation. An exhausted internal run budget remains terminal (`BUDGET_EXHAUSTED`). If quota runs out only during optional conflict review, keep the validated alternatives for human review and skip further adjudication in that pass. Earlier generic failures stay unchanged because their provider cause was never stored.

- `MeetingExtractor` provides the application-specific contract; implement LangChain provider/tool adapters behind it and a LangGraph semantic graph inside Temporal Activities. The default simulator/fake model makes the same orchestration runnable without API keys or external network access, with representative latency, failures and reviewable suggestions. Keep graph loops/branches and calls explicitly bounded; no autonomous agent or separate durable graph checkpointer is required.
- An optional real provider adapter uses worker-only credentials supplied through validated environment/secret-file configuration, versioned prompts and explicit request budgets. For real data, do not send content to an external provider until privacy/retention, residency and authorization requirements have been addressed. Never commit secrets.
- M13 selects OpenAI through LangChain with local o200k tokenization. The API records the requested profile from server configuration. Only the worker receives the model identifiers and key. It checks the run profile, pins the selected model in the usage ledger and fingerprints the model, prompt and structured schema for chunk reuse. SDK retries are disabled. The optional prefix hint is off by default. Calls use a seven-second timeout inside a bounded chunk Activity with heartbeats. Tracing is disabled. The simulator remains the Compose default.
- M14 runs an in-memory LangGraph inside the chunk Activity. The API and worker share the CASL meeting policy and parameterized SearchService in `@seedext/db`. Only the graph can initiate retrieval. A distinct optional model can repair a repeatedly invalid chunk or confirm one existing alternative within a same-title conflict. Each call reserves capacity under the PostgreSQL run lock. Unresolved alternatives stay separate. Temporal retries rebuild graph state from validated chunks and the cumulative ledger.
- The API reuses the latest run matching organization, meeting, transcript hash and versioned provider profile. The concrete model is pinned by the worker in the usage ledger. Changing `LLM_MODEL` alone does not force another extraction. The UI shows the latest run for the meeting. Keep simulator and provider data in separate Compose projects to compare them.
- The run ledger distinguishes reservations, estimates, reported input/output, cached input, retrieval, model selection, call reasons and chunk reuse. Cached input is a subset of reported input. No prices or monetary savings are computed. Use `scripts/openai/m004.sql` for a read-only comparison.
- Evaluate an initial baseline on representative short and long meetings before claiming savings: compare recall of actions/decisions, attribution, source validity, duplicates, latency and total token usage across all model calls. No claim of semantic quality from compression ratios alone.
- Include `m-004` for the long-input benchmark, `m-006` for bilingual transcription, and `m-012` for unresolved speakers; measure actual token counts rather than assuming a 125-minute recording must be chunked. Eleven of the twelve meetings have only 2–4 minutes of recorded content.

**Semantic compression is explicitly out of scope:** do not use Headroom, LLM pre-summarization, semantic pruning or other lossy transcript compression to omit input utterances. Preserve complete initial transcript coverage. Embeddings/pgvector and Elasticsearch remain deferred; targeted semantic consolidation through bounded model routing is distinct from compressing the transcript itself.

## 8. Human review, revisions and business auditing

Review state (`DRAFT`, `APPROVED`, `REJECTED`) and action status (`OPEN`, `DONE`) are independent. Generated items start with a system revision. Human changes append immutable snapshots. Editing content returns an item to draft, while completion alone preserves approval.

For concurrent edits, the client sends the expected item version. Perform a scoped conditional update on `(id, expectedVersion)` and increment the version atomically; return the tRPC `CONFLICT` error with a safe domain code if another authorized edit has won. Reload the current item and allow the user to retry; never silently overwrite.

### Audit semantics

Business audit rows are distinct from entity revisions and technical logs. Record who requested/performed each meaningful operation, what it affected, and when. Example events:

- `EXTRACTION_REQUESTED`, `EXTRACTION_STARTED`, `EXTRACTION_RETRIED`, `EXTRACTION_COMPLETED`, `EXTRACTION_FAILED`
- `ITEM_UPDATED`, `ITEM_APPROVED`, `ITEM_REJECTED`, `ACTION_STATUS_CHANGED`
- `SHARE_GRANTED`, `SHARE_REVOKED`

`AuditEvent` records actor, target, type, server time and limited metadata such as generation or changed field names. Full item snapshots belong to `ItemRevision`. Transcripts, keys, raw prompts and provider responses stay out of audit events.

Expose an authorized meeting Activity view. Treat share recipients as read-only viewers of approved content, not readers of internal activity or source data. Technical authorization denials are security/technical telemetry rather than successful business audit events.

## 9. tRPC API and frontend

Host the internal tRPC router using the Fastify adapter, under `/trpc`. Compose typed feature routers, use Zod input/output schemas, and expose the inferred `AppRouter` type to the frontend through a type-only import. Do not import server runtime, credentials, Prisma or business services into the browser bundle. Use the official tRPC integration with TanStack Query for typed query/mutation options, polling and cache invalidation; start with non-batched HTTP requests if that simplifies debugging and per-procedure monitoring.

Build request context from the resolved demo identity. Authentication middleware is not a substitute for CASL resource checks in the business services. Map domain errors consistently to safe tRPC errors (`UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `BAD_REQUEST`, `CONFLICT`, `INTERNAL_SERVER_ERROR`), with a stable domain code and correlation/request ID where useful. Do not expose stack traces, raw provider errors or internal database content to clients.

| Procedure | Kind | Purpose |
|---|---|---|
| `ping` | Query | Health check of the tRPC transport and server request ID |
| `demo.listUsers` | Query | Public directory of synthetic names and IDs in demo mode |
| `viewer.me` | Query | Resolved viewer context |
| `meetings.list` | Query | Authorized meeting IDs, titles and start times |
| `meetings.colleagues` | Query | Same-organization directory for owners and participants |
| `meetings.get` | Query | Authorized metadata and result view, with appropriate DTO |
| `meetings.transcript` | Query | Owner/participant-only transcript/segments |
| `extraction.request` | Mutation | Request or reuse a run and return its ID and status immediately |
| `extraction.retry` | Mutation | Advance a failed generation explicitly when the remaining budget permits |
| `extraction.status` | Query | Authorized status, progress and safe failure code |
| `extraction.details` | Query | Owner and participant only. Terminal run aggregates scoped to meeting, run and generation |
| `items.create` | Mutation | Owner or participant creates a manual draft, optionally citing one turn |
| `items.update` | Mutation | Scoped, version-checked correction or review |
| `items.revisions` | Query | Owner/participant-only entity history |
| `items.myActions` | Query | Authorized assigned actions across meetings |
| `shares.list` | Query | List existing shares (owner only) |
| `shares.grant` | Mutation | Owner grants approved-result access to a same-organization recipient |
| `shares.revoke` | Mutation | Owner revokes share |
| `meetings.activity` | Query | Owner/participant-only audit activity |
| `search.items` | Query | Ranked full-text search and structured filters over authorized actions/decisions |
| `search.transcripts` | Query | Ranked transcript-segment search, limited to owner/participant-accessible meetings; never accessible via a results-only share |

Keep operational endpoints as native Fastify HTTP routes: `GET /health/live`, `GET /health/ready` and internal `GET /metrics`. Do not duplicate application procedures as REST routes or add an OpenAPI bridge for the exercise. A later public API can expose a curated versioned REST surface on the same Fastify server by reusing the transport-independent services and Zod contracts; it will require its own authentication, access policies and public contract review.

Private meeting details include the configured extraction mode so the browser can flag external calls before launch. The expandable run panel reads the persisted profile, allowlisted model names, latest processing duration and cumulative usage on demand. Simulator estimates are distinct from provider reports. Cached tokens are a subset of input. Missing reports are flagged. The response omits raw ledgers, candidates and error bodies.

The React workspace uses `/`, `/reunions/:meetingId`, `/actions` and `/search`. TanStack Query polls active runs every 1.5 seconds. Each identity gets a fresh client and scoped cache. Switching cancels in-flight work, clears the cache and resets private forms. Zustand holds the demo identity. Only its public ID is saved in tab session storage. React Hook Form handles edits and sharing. Structured search filters live in the URL. Search text stays in memory and requests are debounced by 300 ms.

### Frontend internationalization

The web app bundles French and English JSON catalogs in `apps/web/src/locales/`.
At startup, `apps/web/src/i18n.ts` selects the first supported language in
the browser's ordered preferences, matching regional variants by primary
language. It uses `navigator.language` if the list is empty and defaults to
English when neither language matches. Reload to apply a browser preference
change. The choice is independent of demo identity and meeting language.

Components read typed messages from the selected catalog. The document
language, title, accessible labels, notifications and errors follow that
selection. Native `Intl` formatting localizes dates, durations and percentages.
Meeting times stay in Europe/Paris. Preserve user names, meeting titles,
transcripts, evidence and extracted or edited content exactly as supplied.
Translations require no network request, model call or persisted user setting.

## 10. Observability, configuration and operational safety

- Pino emits the request ID, matched operation, safe outcome and duration. Correlate a new extraction through its outbox correlation ID, run ID and workflow ID. Activity logs include the attempt and a limited outcome such as `quota`. The worker discards raw provider diagnostics. Detailed provider request IDs, free-form messages and complete HTTP responses are unavailable for retrospective debugging. Never log request bodies, raw URLs, transcripts, model output or credentials.
- HTTP, tRPC, workflow, job and model durations use low-cardinality histograms. Process counters track denials and Activity retries. Worker gauges expose database totals for jobs, pending outbox messages, token accounting, retrieval, escalations and chunk reuse, plus RabbitMQ ready queue depth. Check dependency health before interpreting snapshots.
- API `live` checks process responsiveness; `ready` checks PostgreSQL. Because the worker owns the outbox dispatcher and Temporal starter, the API needs no RabbitMQ or Temporal credentials/connectivity, and can continue durably recording requests during a broker/workflow-service outage. Worker readiness checks PostgreSQL, RabbitMQ and Temporal. Configure bounded timeouts and shutdown behavior. Use safe Temporal workflow IDs/task outcomes and LangGraph stage metrics for correlation; do not send confidential traces to external services.
- `prom-client` serves `/metrics` on separate listeners, API 9101 and worker 9102, on container loopback by default. The monitoring overlay makes them reachable within the Compose network. Only Grafana publishes a monitoring port on host loopback (3300).
- Business audit remains in PostgreSQL and is not derived from technical logs. No distributed tracing infrastructure is necessary for the test.

### Typed environment and secrets management

Each executable owns a small `config.ts` module that reads environment variables at its startup boundary, validates them with Zod, and exports typed immutable configuration. Business modules consume parsed config rather than reading `process.env` repeatedly. Log only safe configuration validation field names/codes; never print supplied values, connection strings or complete environment/config objects. Reject invalid or missing required configuration before opening listeners or starting a worker. For the worker, require provider credentials/model configuration only when `EXTRACTOR_MODE=llm`; default to `simulated` for the one-command demo. Nest the execution budget and model-routing settings inside the validated worker config, including positive bounds and cross-field checks. Public frontend config is separate and must not import server config.

| Configuration/secret | Web bundle | API | Worker |
|---|:---:|:---:|:---:|
| Public API path/base URL | Yes | — | — |
| `APP_MODE=demo` | No | Required | No |
| `DATABASE_URL` | No | Yes | Yes |
| `RABBITMQ_URL` | No | No | Yes |
| Temporal address, namespace, task queue and optional service credentials | No | No | Yes |
| `EXTRACTOR_MODE` | No | Yes | Yes |
| Model, cache and optional escalation settings | No | No | Yes |
| `LLM_API_KEY` or provider credentials | No | No | Yes (only real provider mode) |
| `LOG_LEVEL` and service-specific ports/timeouts | Public-only settings | Yes | Yes |

- `APP_MODE` controls demo behavior independently of `NODE_ENV`. A demo can use a production build of the assets, but an explicitly non-demo deployment must refuse to start with simulated authentication. Do not claim production authentication has been implemented. Authentication and authorization remain the API's responsibility.
- Commit `.env.example` and an isolated non-secret test example. Keep actual `.env`, `.env.local`, mode-specific private env overrides, secret files and generated local configuration out of Git and Docker build contexts with `.gitignore` and `.dockerignore`. Never put secrets into Dockerfile `ARG`/`ENV`, image layers, Compose YAML, frontend assets or command output. Local simulator-only Compose defaults may use clearly labeled non-secret development credentials on the internal container network so no setup or paid provider key is needed.
- The optional `compose.openai.yaml` overlay selects `llm` for the API and worker together. The launchers in `scripts/openai/` use masked input. Compose consumes the temporary `SEEDEXT_OPENAI_KEY` from its process environment and mounts `/run/secrets/openai_key` only in the worker. The worker resolves `LLM_API_KEY_FILE` at startup. No application file stores the key. Treat the host, Docker daemon and worker as trusted. Host processes can instead use `LLM_API_KEY` or `LLM_API_KEY_FILE`, never both.
- All `VITE_*` variables are public build-time browser configuration. Only allowlist necessary public settings (prefer a relative `/trpc` proxy path); no database URLs, API keys, session credentials or provider settings. Never embed private configuration in generated bundles, public source maps or response payloads.
- Gitleaks runs in CI with a pinned version, detects accidentally committed secrets and reports sanitized diagnostics; do not rely on scanning alone. CI uses isolated test credentials and the simulator. No Vault or cloud secret-manager deployment is required; production deployment could inject secrets from an external manager through this interface without changing business logic.

## 11. Deterministic development utilities and agent token budget

Provide small, reusable commands and concise diagnostics instead of repeatedly asking a coding agent to inspect whole files, manually extract data or parse noisy logs. Use standard shell tools (`rg`, `cp`/`Copy-Item`, Git) for straightforward file operations; wrap only operations that are project-specific or repeated.

| Command | Result |
|---|---|
| `pnpm data:inspect` | Counts, detected formats, field/schema summaries, referential integrity warnings; no transcript dumps |
| `pnpm data:import` | Validates and inserts missing fixtures, preserving existing meetings and changes |
| `pnpm db:migrate` | Applies checked-in migrations to configured local database |
| `pnpm test:auth` | Tenant/participant/share authorization tests |
| `pnpm test:api` | API integration tests against isolated test infrastructure |
| `pnpm test:extraction` | Extractor, normalization, chunking, dedup and failure tests |
| `pnpm test:integration` | Real PostgreSQL, RabbitMQ, Temporal and HTTP communication tests, isolated from demo data |
| `pnpm test:e2e` | One real-browser smoke journey against the complete simulator stack |
| `pnpm test:operations` | Monitoring, outage recovery, shutdown, OpenAI secret isolation and SQL report execution |
| `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` | Standard verification tasks |
| `pnpm verify` | Runs the agreed local quality gate in sequence |

See [the runbook](RUNBOOK.md) for focused checks. The simulator baseline is a regression fixture. A human-annotated quality benchmark and automated prompt comparisons are proposed in [NEXT.md](NEXT.md).

## 12. Verification and CI

Testing is part of every milestone, not a separate activity deferred to the end. Use Vitest for pure modules and automated contract/integration tests, React Testing Library for UI behavior, and one focused Playwright smoke test for the full user journey. The plan specifies the required automated checks per milestone, with only read-only fixture/setup checks before the test runner exists. Introduce each service's communication tests in the same milestone as its integration. Tests must exercise actual protected tRPC procedures through the Fastify HTTP transport (including real HTTP in cross-service tests) rather than merely asserting CASL rules or invoking direct callers in isolation. Demonstrate the API independently of the React frontend during the debrief.

### Service communication testing strategy

| Boundary | Required real integration proof |
|---|---|
| Web ↔ API | Browser/tRPC client uses the actual HTTP API; verify request/response contract, identity context, permission denial, network/error states and stale-cache prevention. |
| API/worker ↔ PostgreSQL | Real database and checked-in migrations; verify scoped queries, constraints, atomic mutations/outbox writes, rollback, persistence and concurrent version conflicts. |
| Worker/outbox ↔ RabbitMQ | Real AMQP exchange/queue, publisher confirmations, validated payloads, manual acknowledgements, nack/redelivery, malformed-message dead-lettering and retry after temporary unavailability. |
| RabbitMQ consumer ↔ Temporal | After a real message delivery, start the real workflow using its deterministic ID. Confirm ACK only after initiation acceptance; exercise duplicate and failed initiation/redelivery paths. |
| Temporal ↔ worker Activities ↔ PostgreSQL | Real Temporal server and worker, task queue and retries/timeouts; verify durable recovery after worker restart, persisted progress, idempotent finalization and reuse of completed chunk artifacts. |
| Worker ↔ model/tools | Verify LangChain/LangGraph contracts and authorized FTS retrieval; use a deterministic fake provider to simulate success, errors, malformed output, timeouts and budget limits. External provider calls are never required for CI. |
| Complete asynchronous path | Real HTTP request → transactional PostgreSQL outbox → RabbitMQ → Temporal → Activities → committed items/status → authorized HTTP read. Assert both normal and recoverable failure paths, including duplicated messages and no duplicate business effects. |

- Use actual infrastructure instances at the boundaries above; mocks or direct function calls alone do not prove communication. Contract tests exercise both sides' shared Zod schemas, event version/type, correlation IDs, minimal payloads and invalid input rejection. Fakes are appropriate for the not-yet-built downstream service in its isolated milestone and for the external model provider; replace the service stub with the real integration test as soon as both systems are available.
- Keep tests deterministic and isolated: dedicated Compose test profile or project, separate app database, unique queues/workflow IDs/task queues as needed, scoped fixture setup/cleanup, bounded health checks and condition-based waiting with useful timeout failures. Do not rely on arbitrary sleeps, production credentials, shared demo state or destructive resets of existing volumes.
- Keep fast unit tests separate from infrastructure-dependent suites. Run targeted tests during development, then the cumulative regression gate before accepting a new milestone. CI runs all required transport/integration tests and the simulator smoke journey without external model credentials. A skipped or unexecuted mandatory test leaves its gate unverified; report the blocker instead of silently passing it.

Required test scenarios:

- Same-organization non-participant and cross-organization user cannot list, fetch, edit, retry or inspect jobs/items/transcripts/audit by known IDs.
- Explicit fixture regression: import `m-010` without the invalid `u-103` grant; check that user `u-103` receives no access through list or direct-ID endpoints. Valid recipient `u-201` can see approved results. Verify that admin status alone does not grant access to confidential `m-005`.
- A valid share permits approved results only; no draft/rejected content, transcripts, evidence or private audit fields leak. Revocation removes access; cross-organization grant and reassignment fail.
- Non-owner participants cannot manage shares; valid owners can. Restarting/re-running the seed must not restore a revoked imported grant.
- Search results, highlights, totals and pagination do not expose unauthorized or revoked data. `m-005` private transcript and `m-010` invalid share remain inaccessible through FTS; shared recipients find approved items only. An LLM retrieval tool cannot override its meeting scope, exceed its budget or fetch foreign-organization segments. Test lexical retrieval failure without dropping complete initial extraction coverage.
- Simulate a multi-chunk run failing in the middle; retry reuses only the exact validated successful chunks and does not call the model again for them. Repeated delivery does not duplicate candidates/items. Test a changed fingerprint, truncated response and attempted cross-tenant cache reuse.
- Test per-call and cumulative budgets across retries, including retrieval and escalation limits; exhausted budget never publishes partial successful results. Verify compact structured validation, stable prompt prefix, deterministic escalation criteria, and usage reporting for primary/fallback calls and cached vs uncached tokens using provider fakes. A missing stronger model or unsupported prompt cache must degrade safely.
- Two simultaneous edits of the same version cannot both succeed; successful mutations have revision and audit records.
- Extraction is asynchronous; app remains navigable; job state is visible after refresh; a failure is recoverable; duplicate messages/results do not create duplicate items; already-corrected items are never silently overwritten.
- Parser/normalizer retain all original utterance text and stable references; chunking honors the configured budget; invalid/missing source IDs and invented/mismatched owners are rejected or left unresolved; output shape is validated.
- External participants and anonymous `m-012` speakers do not produce fabricated user IDs; bilingual `m-006` content is preserved; `m-004` passes the token budget/chunking path. Ensure the My actions view relies on resolved account IDs.
- Smoke test startup with no provider credentials and clearly demonstrate the simulator's success and failure paths.
- Test that switching the demo identity clears private UI/forms and cached server queries, and cancels pending debounced searches; no stale results or private Zustand persistence may expose the previous user's data. Verify request-limiting behavior for relevant procedures. One Playwright test must cover select user → extract → review/edit/approve → share → switch viewer → verify access/revocation.
- Test per-app configuration validation: simulator starts without credentials; real provider mode rejects missing key/model; invalid budgets and conflicting secret sources fail safely; the API does not require broker or LLM credentials; a non-demo deployment cannot start with the demo auth selector. Ensure the web build has no private environment values and configuration errors/logs do not disclose secrets.

GitHub Actions: install from the lockfile, lint, type-check, unit tests, real-service integration tests, build, simulator browser smoke test and Gitleaks secret scanning. Use service containers or a dedicated Compose integration profile. Pin runtime/container/scanner versions and keep generated artifacts and secrets out of Git. Avoid flakes from real LLM calls in CI.

## 13. Implementation plan and acceptance gates

`IMPLEMENTATION_PLAN.md` defines the sequential milestones, dependencies, scope boundaries, runnable verification gates and proposed commit boundaries. Delivery deadline: Monday, 21 December 2026 at 12:00 (Europe/Paris). Start only one milestone at a time; each is a self-contained increment with its own acceptance checks. Use a stub/fake to verify an interface before integrating the next technology. Do not start RabbitMQ, Temporal, LangChain, LangGraph and the frontend all in one milestone.

Prioritize the secure, working vertical slice and one-command startup. Integrate and verify infrastructure services independently, then prove a simulated extraction end to end before introducing provider-specific AI features. The simulator remains the default; real provider caching and multi-model quality/cost claims require actual measured runs. Deferred polish or benchmarking must not weaken security or conceal incomplete work. Preserve genuine incremental Git history and leave a buffer for clean-start and debrief preparation before the deadline.

### Start command

Run `docker compose up --build` without an environment file or provider credentials. Compose starts the Temporal development server with its own persistent SQLite volume. The initializer applies PostgreSQL migrations and imports missing fixtures before the API and worker start. See the [README](README.md) for the local demo and the [runbook](RUNBOOK.md) for configuration. Optional monitoring uses `docker compose -f compose.yaml -f compose.observability.yaml --profile observability up --build`.

### Deliverables

- A Git repository with genuine incremental history; no squash or fabricated progress.
- `README.md`: actual quick start, demo scenarios, configuration, commands and known limitations.
- `DECISIONS.md` (≤ one page): critical tradeoffs—CASL/tenant isolation, relational vs raw JSONB, asynchronous durability, human corrections, tokens; internal tRPC versus an unnecessary parallel public REST surface if space permits.
- `AI_USAGE.md` (≤ half page): actual tools, delegation, versioned guardrails, verification and one real detected agent error with evidence. Never invent a mistake for the brief.
- `NEXT.md` (≤ half page or code): highest-value next increment, grounded in observed limitations, not a feature wishlist.

The optional OpenAI override selects `gpt-6-luna` via Chat Completions with `reasoning_effort=none`, a completion token cap and no temperature override. The o200k estimate is for planning. Provider counts include any automatic cache reads even without an explicit cache key. The [live benchmark](BENCHMARK.md) records usage, latency and a manual recovery after validation failures. CI uses synthetic HTTP responses for model calls.
