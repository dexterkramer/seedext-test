# Seedext — Implementation Architecture

**Status:** implementation blueprint · **Submission deadline:** Monday, 21 December 2026 at 12:00 (Europe/Paris) · **Scope:** a secure, working vertical slice rather than a production platform. The brief suggests 4–6 hours of work; this is not a hard execution limit. Deliver in sequential, independently verified milestones defined in `IMPLEMENTATION_PLAN.md`.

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
| Configuration and secrets | Per-app typed Zod configuration, local `.env`, explicit Compose injection and optional secret files | Fail fast, least-privilege credential distribution, runnable simulator without paid credentials |
| Secret scanning | Gitleaks in CI | Prevent accidental secret commits without introducing a runtime secrets manager |
| Verification | Vitest, real-service integration tests, React Testing Library, one Playwright end-to-end smoke test, ESLint, Prettier, GitHub Actions | Repeatable behavioral, service communication and security checks and consistent code |
| Utilities | `lodash-es` selective imports, `fast-json-stable-stringify`, Node `crypto`, `tsx`, provider SDK/tokenizer | Reuse proven primitives and deterministic utilities without unnecessary wrappers |
| Deployment | Docker Compose | One-command startup; no external credentials required in simulation mode |

No additional document/vector database, Elasticsearch, Redis, WebSocket server, microservice mesh or autonomous extraction agent is required. PostgreSQL JSONB preserves raw structured outputs; normalized relational items support cross-meeting queries and access control. Native PostgreSQL FTS supplies the initial search backend. Temporal replaces custom job scheduling/recovery; LangGraph models bounded AI processing steps, with LangChain providing model/tool abstractions. Avoid duplicating durable state between these frameworks. Elasticsearch and vector search remain deferred. tRPC is our internal API transport; no parallel REST/OpenAPI application surface is required in the MVP. Keep services and Zod schemas transport-independent so selected public REST endpoints can be added later without rewriting business logic. Outbound calls to external APIs remain unaffected.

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
  Graph --> Chain[LangChain provider and tool adapters]
  Chain -->|Optional real model calls| LLM[LLM provider]
  Chain -->|Scoped FTS evidence lookup| DB
  Temporal -->|Separate internal persistence database| TDB[(Temporal database)]
  API -. metrics .-> Obs[Optional Prometheus / Grafana]
  Worker -. metrics .-> Obs
```

Business data stays in the application PostgreSQL database. Temporal uses its own persistence database and never exposes its internal tables to Prisma. RabbitMQ messages and Temporal workflow/Activity parameters/results contain identifiers and small safe metadata, not transcript text, raw prompts, credentials, or raw model output. API and worker may share the same built Node image with different entry points. The outbox dispatcher, RabbitMQ workflow starter and Temporal Worker can run in one worker process initially; keep their responsibilities explicit. Run one instance by default and prove idempotence before scaling.

## 4. Repository structure

```text
seedext/
  apps/
    api/src/
      config.ts             # Validated API-only runtime configuration
      auth/                 # Demo identity + request context
      authorization/       # Central CASL ability and policy helpers
      trpc/                 # Router composition, typed context and middleware
      meetings/
      items/               # Actions, decisions, review, revisions
      shares/
      search/               # Authorized lexical search over items and transcript segments
      extractions/
      audit/
      infrastructure/      # HTTP, database, messaging, observability
    worker/src/
      config.ts             # Worker-only runtime config and credentials
      messaging/            # RabbitMQ integration event dispatcher and workflow starter
      temporal/             # Workflow definitions, Activities and Worker bootstrap
      extraction/           # LangGraph semantic workflow and bounded tools
    web/src/                # Routes, features, query client and public config.ts
  packages/
    config/                 # Small reusable server-only env validation / secret-file helpers
    db/                     # Prisma schema, migrations, client, import/seed
    contracts/              # Transport-independent Zod schemas, DTOs and shared enums
    extraction-core/        # Pure transcript and result transformations
    llm/                    # Provider interface, simulator, versioned prompts
    observability/          # Logging, metrics helpers
  scripts/                  # Small deterministic development/evaluation utilities
  data/                     # Supplied synthetic fixtures; inspect license/contents
  tests/                    # Cross-module integration tests and evaluation fixtures
  infra/                    # Temporal/RabbitMQ and optional monitoring configuration
  compose.yaml
  .env.example             # Public documentation and local-only defaults/placeholders
  .env.test.example        # Non-sensitive isolated test configuration example
  .gitignore
  .dockerignore
  pnpm-workspace.yaml
  AGENTS.md
  ARCHITECTURE.md
  IMPLEMENTATION_PLAN.md
  README.md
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

Use the supplied identifiers where appropriate and enforce referential integrity. Each supplied user belongs to exactly one organization, so use a direct organization foreign key rather than a speculative membership junction table. Choose exact column types and keys in the initial migration.

| Entity | Important fields / relationships |
|---|---|
| `Organization` | `id`, name, sector |
| `User` | `id`, `organizationId`, display name, email, title, role (`ADMIN`, `MEMBER`) |
| `Meeting` | `id`, `organizationId`, `ownerId`, title, `startedAt`, duration minutes, language(s), source (`ASSISTANT`, `IMPORT`), transcript hash |
| `MeetingParticipant` | `meetingId`, internal `userId`, unique participant |
| `ExternalParticipant` | Meeting-scoped ID, meeting ID, name, optional company and title; no application account or access grant |
| `TranscriptSegment` | `meetingId`, stable segment ID/order, original speaker label, optional resolved internal `userId` or external participant ID, original text, start/end seconds |
| `MeetingShare` | `meetingId`, `organizationId`, recipient ID, origin (`IMPORTED` or `USER`), nullable granted-by ID, created/imported time; unique active share. Imported data does not identify a grantor, so do not fabricate one. |
| `ExtractionRun` | `id`, meeting ID, requester, business-visible state/progress projection, Temporal workflow ID/execution generation, transcript hash, prompt/model/extraction config versions, execution budget and cumulative usage, raw structured result JSONB, safe outcome/error, timing and token metrics. Not a custom job scheduler. |
| `ExtractionChunk` | `runId`, stable chunk index and segment bounds, exact normalized-input fingerprint, validated candidate JSONB, actual model/prompt/config version and usage; unique `(runId, chunkIndex)`. Stores reusable artifacts, not independent task scheduling/leases. |
| `MeetingItem` | `id`, meeting ID, extraction run ID, kind (`ACTION` or `DECISION`), title/description, source segment IDs, nullable `assigneeUserId`, nullable `assigneeLabel`, optional due date, review state, action status, version, timestamps |
| `ItemRevision` | `itemId`, revision number, full resulting state snapshot as JSONB, actor, origin, timestamp; unique `(itemId, version)` |
| `AuditEvent` | organization ID, meeting ID, actor type and actor ID, event type, target type/ID, minimal metadata, timestamp |
| `OutboxMessage` | run ID, execution generation, integration event type, publication state/attempt metadata, creation time; durable delivery of workflow-start events only (and later integration events), not per-chunk scheduling |

Add native PostgreSQL full-text search projections over `TranscriptSegment.text` and `MeetingItem` title/description, backed by suitable GIN indexes in checked-in SQL migrations. Index searchable text using `tsvector` and query it with a parameterized `tsquery`; evaluate French/English language configuration against the bilingual fixture rather than silently discarding words. Keep indexes synchronized with the current item state through database-generated expressions or another transactional approach. No standalone search index needs to be populated externally.

`MeetingItem` is a proposed compact physical representation of the two distinct business concepts. Use a discriminated DTO and enforce that decision records do not have action-specific assignee/status/deadline values. Separate tables are also acceptable if that proves simpler in implementation.

For action assignees, distinguish a resolved internal account (`assigneeUserId`) from a known external person or unresolved speaker label (`assigneeLabel`). Resolve speaker labels deterministically against meeting participants and its external-participant list; never infer that the meeting owner is an anonymous speaker, never create accounts from transcript names, and never link to an ambiguous or foreign-organization user. Manual review may resolve a label to a valid same-organization user. The My actions view uses resolved user IDs, not name matching.

### Data integrity

- Every meeting and all dependent records are organization-scoped, directly or through an unambiguous parent. Where practical, enforce composite foreign keys or equivalent constraints to prohibit cross-tenant references.
- Unique participants and shares; revision numbers are monotonic and unique per item.
- At most one active extraction per meeting. Use a database constraint (e.g. partial unique index in a SQL migration) or a transactional locking strategy; an application-only check is insufficient under concurrent requests.
- Meeting owners, account participants, resolved internal assignees and share recipients must belong to the meeting's organization; never trust an ID sent by the browser without validation. External/unknown assignee labels do not imply account access. Forbid cross-tenant share rows with composite foreign keys or equivalent strict constraints, not just application policy.
- Original transcript text and segment identifiers remain unchanged. Extracted source IDs are validated against the same meeting. Store output snapshots, not duplicated transcript content.
- Migrations are checked in. Seed/import is repeatable, validates references and emits a concise warning for rejected cross-tenant grants, and does not reset or overwrite human edits. Initial shares are seeded only once; restarting must not resurrect a revoked imported grant. Preserve the source ZIP without alteration.

## 6. Identity and authorization

### Demo authentication

The exercise allows a user selector. Resolve the selected user against the seeded dataset in the API, then derive organization membership from server-side records. A demo identity header or server session is acceptable, clearly labeled as simulation; it is not production authentication. Enable demo authentication only through an explicit application-mode configuration, independent of `NODE_ENV`. A non-demo deployment must fail closed until real authentication is implemented; do not silently enable demo endpoints. Never accept a client-supplied organization or role as authority. When switching users, scope the frontend query cache by identity and remove stale private data.

### Policy model: RBAC + relationship-based access

Apply the organization boundary independently of CASL resource rules. CASL expresses resource permissions based on ownership, participation and explicit share relationships; PostgreSQL stores the relationships as the single source of truth. The `ADMIN` role never bypasses meeting-level content authorization.

| Operation | Owner | Other participant | Same-org shared recipient | Unshared same-org member (including admin) | Different org |
|---|:---:|:---:|:---:|:---:|:---:|
| List/open minimal meeting metadata | Yes | Yes | Yes | No | No |
| Read original transcript or source excerpts | Yes | Yes | No | No | No |
| Read all current extraction results | Yes | Yes | No | No | No |
| Read approved results | Yes | Yes | Yes | No | No |
| Request/retry extraction | Yes | Yes | No | No | No |
| Edit/review/complete items | Yes | Yes | No | No | No |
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
4. Temporal orchestrates `prepareExtraction(runId)`, `extractChunk(runId, chunkId)` for all planned chunks, `consolidateResults(runId)` and `finalizeExtraction(runId)` as Activities. The deterministic Workflow code contains orchestration only—not database, file, network, model calls or non-deterministic business logic. Activities load authorized run scope from PostgreSQL, update the business-visible progress projection and persist reusable artifacts. Pass only IDs and small safe metadata through Temporal history. Configure Temporal task queue, Activity timeouts, bounded retries and concurrency. The worker polls Temporal; it does not implement a second database-based lease/retry scheduler.
5. LangGraph runs bounded extraction/validation/retrieval/escalation logic inside the relevant Activities. LangChain supplies provider and typed tool interfaces. Persist each validated intermediate chunk and its usage immediately; return only chunk references to Temporal. On Activity retry, use the exact-input fingerprint/cache before issuing another provider call. After all required chunk artifacts are complete, consolidate and atomically commit generated items, initial revisions, completion audit event and run completion projection. Guard idempotent writes and stale execution generations. No partial candidate set is exposed as a successful extraction.
6. Temporal handles transient Activity retry and recovery after worker crashes. Terminal failures, including exhausted budgets or invalid/truncated outputs after bounded retry, update the business state and audit via an idempotent Activity; do not silently truncate or publish partial results. A user-approved explicit retry after a terminal workflow may create a new persisted execution generation/workflow ID for the same extraction run, subject to budget/configuration policy and reuse of valid chunk artifacts. Do not reuse a completed extraction in a way that overwrites human edits. Do not hold database transactions open during model/network calls.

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
| Validate | Zod plus domain checks (known IDs, valid fields, same-meeting sources, no invented person/deadline accepted blindly) |
| Resolve | Map speaker/person/source IDs to stored records; preserve known external or unresolved labels and leave the internal user ID null; do not infer identity from ownership or create accounts; avoid copying source text into generated output |
| Deduplicate | Exact/normalized matching first; ambiguous semantic merge only if necessary, with explicit tests and human review |
| Consolidate | Progressive consolidation: normalize and deduplicate exact candidates in code, group only potential overlaps/conflicts, retrieve targeted evidence and escalate unresolved groups if needed; avoid resending entire transcripts or comparing every pair with the LLM |
| Persist | Store a compact raw structured snapshot and relational items, not repeated input text |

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

The provider must not repeat full source quotes, timestamps, account IDs already represented by speaker IDs, audit/version metadata, or verbose reasoning/explanations. The backend reconstructs them from original segments, validated references and business rules. Keep property names readable, use nullable fields for genuine unknowns, and preserve meaningful details in the item text where needed. Validate output with Zod and domain checks; avoid hard item-count truncation that would hide decisions. An output that hit its cap or was truncated is incomplete, not a successful extraction.

### Intermediate chunk caching and resumability (required)

Derive stable chunk IDs from the run and actual chunk plan. Fingerprint the exact model input, including normalized turns, overlap/context, stable prompt and schema versions, model identity and extraction configuration. Store the fingerprint and validated compact candidate result in `ExtractionChunk`. Resume uses only results that match the same tenant, meeting, exact input and compatible configuration; an error or partial response is never a cache hit. Default to reuse within the same extraction run, not cross-tenant or speculative cross-meeting reuse. Use unique keys and idempotent Activity writes to avoid duplicate persisted chunks after Temporal retries. This is business-artifact caching, not a second workflow checkpointing system. A successful prior chunk does not need another provider call when a later chunk or consolidation fails. If the provider times out without a durable successful result, retry may incur another billable call; do not promise exactly-once inference.

### Explicit execution budgets (required)

Use a server-configured, versioned budget per extraction run. It should include:

```typescript
interface ExtractionBudget {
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

Set realistic defaults from the fixture sizes, chosen provider limits and evaluation results. Before each call, account for estimated input and reserved output, including tool definitions and additional context. Update persisted cumulative usage from actual reported usage afterward. Budget counters survive worker retries and are charged/reserved before another call is issued; concurrent workers cannot each consume the same remaining budget. Use conservative accounting for ambiguous failed/timeout calls rather than treating unknown usage as zero. Bound wall-clock time, retrieval outputs and retries. On exhaustion, terminate with `BUDGET_EXHAUSTED` (or equivalent safe code); retain validated intermediate chunks for diagnostic/recovery purposes, but do not publish partial items as complete. A retry must respect server policy and remaining budget; the model cannot increase it.

### Prompt caching and model routing (provider-dependent)

- Stable, versioned prompt prefix: extraction rules, compact response schema and safety instructions precede variable meeting/chunk content. Keep canonical ordering and avoid inserting timestamps, random IDs or run-specific content into the common prefix. Enable provider-supported prompt caching where available and allowed by data-handling requirements; do not assume eligibility or discounts. Never cache or reuse private extraction responses across organizations. Track cached vs uncached input tokens and actual/estimated provider cost separately from total tokens. Cache-hit savings are a billing optimization, not necessarily a reduction of logical context size.
- Configurable two-tier routing: set a cost-efficient primary extraction model and a stronger reasoning/escalation model where supported. The primary produces compact candidates; deterministic validation, participant/source checks and conflict detection run first. Escalate only unresolved ambiguous candidate groups or bounded repeated schema failures—not every chunk or every candidate. Examples include contradictory extracted deadlines, competing owners or genuinely uncertain equivalence. If cheap deterministic repair/retrieval suffices, avoid another model call. Do not rely on an uncalibrated model confidence field or treat a stronger model as proof of correctness. Preserve conflicting/unknown values for human review if escalation remains inconclusive or budget is unavailable. Record which model was actually invoked, why it was chosen and its usage, without copying private content into logs. If only one model is configured, the same workflow remains valid with no mandatory escalation. The simulator must exercise budget/cache/routing behavior deterministically without paid calls.
- Evaluate routing against a single-model baseline and caching against the same effective context/provider, measuring quality, actual total tokens, billed/estimated cost, latency, failures, retries and escalations. Count every intermediate, consolidation, tool-related and fallback call; do not claim model routing reduces token count when it only lowers cost per token.

### Authorized search and bounded retrieval tool

Use a small `SearchService` with PostgreSQL as the only MVP backend. Human users can search actions/decisions with text, type, status, assignee, meeting/date and other structured filters; search transcript text only for meetings whose owner/participant access allows them to read it. Shared-only recipients can search currently approved items but never private transcripts, evidence or draft/rejected content. Combine index queries with authorization before ranking, pagination, snippets or counts are returned. When Prisma raw SQL is necessary for FTS, use parameterized SQL with explicitly verified tenant/resource constraints; never bypass CASL or trust model/client-specified tenant IDs. An indexed result is not proof of authorization.

For a real LLM provider, expose an optional read-only `searchTranscript({ query, limit })` *logical tool*, if supported by the provider. Bind organization, meeting and permitted resource scope in server-side execution context, not in tool arguments. The tool delegates to the same scoped `SearchService` and returns a small ranked list of segment IDs, speaker labels, timestamps and bounded excerpts. Do not expose SQL, arbitrary file paths, broad cross-tenant search or unbounded results. Optionally pair it with `getSegments({ ids })` for exact same-meeting evidence retrieval, with independent permission validation.

The initial extraction always traverses every utterance via single-pass or complete chunk coverage: FTS is lexical retrieval and cannot guarantee recall of every action or decision. Use the tool for targeted ambiguity resolution, checking evidence referenced during consolidation, or later user-driven cross-meeting questions. A deterministic backend call is preferable when the lookup terms/IDs are already known; only let the model request retrieval when it must decide the search terms. The simulator remains runnable without this model tool.

Bound calls per run, result count and cumulative retrieved tokens; deduplicate repeated results, enforce timeouts, return a compact no-match response and retain original source references. Track all model calls, tool calls, retrieved tokens and total model input/output tokens. Compare the targeted retrieval path with a baseline that resends larger context before claiming cost savings; tool schemas, follow-up prompts and additional calls themselves consume tokens. Fall back to the full relevant context or leave uncertainty explicit if retrieval is insufficient.

### Provider and simulator

**Provider quota and recovery.** The worker classifies HTTP 429 responses using structured OpenAI codes and types only. Insufficient quota, depleted credits and hard spending or usage limits stop required extraction immediately. Temporal receives a non-retryable `PROVIDER_QUOTA_EXHAUSTED` failure. A separate Activity can retry writing the failed state and audit event without invoking the model again. Only the safe code crosses the API boundary. French and English messages advise checking the provider balance and spending limits before a manual retry. Ordinary throughput limits still use bounded retries.

Manual retry starts a new generation with the same cumulative budget and reusable validated chunks. An unreported call retains its reservation. An exhausted internal run budget remains terminal (`BUDGET_EXHAUSTED`). If quota runs out only during optional conflict review, keep the validated alternatives for human review and skip further adjudication in that pass. Earlier generic failures stay unchanged because their provider cause was never stored.

- `MeetingExtractor` provides the application-specific contract; implement LangChain provider/tool adapters behind it and a LangGraph semantic graph inside Temporal Activities. The default simulator/fake model makes the same orchestration runnable without API keys or external network access, with representative latency, failures and reviewable suggestions. Keep graph loops/branches and calls explicitly bounded; no autonomous agent or separate durable graph checkpointer is required.
- An optional real provider adapter uses worker-only credentials supplied through validated environment/secret-file configuration, versioned prompts and explicit request budgets. For real data, do not send content to an external provider until privacy/retention, residency and authorization requirements have been addressed. Never commit secrets.
- M13 selects OpenAI through LangChain with local o200k tokenization. The API records the requested profile from server configuration. Only the worker receives the model identifiers and key. It checks the run profile, pins the selected model in the usage ledger and fingerprints the model, prompt and structured schema for chunk reuse. SDK retries are disabled. The optional prefix hint is off by default. Calls use a seven-second timeout inside a bounded chunk Activity with heartbeats. Tracing is disabled. The simulator remains the Compose default.
- M14 runs an in-memory LangGraph inside the chunk Activity. The API and worker share the CASL meeting policy and parameterized SearchService in `@seedext/db`. Only the graph can initiate retrieval. A distinct optional model can repair a repeatedly invalid chunk or confirm one existing alternative within a same-title conflict. Each call reserves capacity under the PostgreSQL run lock. Unresolved alternatives stay separate. Temporal retries rebuild graph state from validated chunks and the cumulative ledger.
- Fingerprint successful extractions using tenant/meeting scope, transcript hash, model ID, prompt version and extraction configuration version. Reuse the result when all match; never reuse across tenants or overwrite human corrections. A failed run can be retried rather than being incorrectly cached as success.
- Persist actual provider usage (`inputTokens`, `outputTokens`, cached and uncached input tokens if reported), call count, retrieved-token count, chunk cache hits/resumes, model escalation count, latency, estimated cost if pricing is configured, and estimated before/after normalization tokens separately. Record provider/model/prompt/config version; do not count cached input twice or present estimated costs as actual billing.
- Evaluate an initial baseline on representative short and long meetings before claiming savings: compare recall of actions/decisions, attribution, source validity, duplicates, latency and total token usage across all model calls. No claim of semantic quality from compression ratios alone.
- Include `m-004` for the long-input benchmark, `m-006` for bilingual transcription, and `m-012` for unresolved speakers; measure actual token counts rather than assuming a 125-minute recording must be chunked. Eleven of the twelve meetings have only 2–4 minutes of recorded content.

**Semantic compression is explicitly out of scope:** do not use Headroom, LLM pre-summarization, semantic pruning or other lossy transcript compression to omit input utterances. Preserve complete initial transcript coverage. Embeddings/pgvector and Elasticsearch remain deferred; targeted semantic consolidation through bounded model routing is distinct from compressing the transcript itself.

## 8. Human review, revisions and business auditing

Review state is independent of action completion: proposed review values `DRAFT`, `APPROVED`, `REJECTED`; action status `OPEN`, `DONE`. Human edits and review/status transitions update the current entity and append a full immutable revision snapshot. Store the actor and origin (`USER`, `AI`, `SYSTEM`). Initial generated items receive revision 1.

For concurrent edits, the client sends the expected item version. Perform a scoped conditional update on `(id, expectedVersion)` and increment the version atomically; return the tRPC `CONFLICT` error with a safe domain code if another authorized edit has won. Reload the current item and allow the user to retry; never silently overwrite.

### Audit semantics

Business audit rows are distinct from entity revisions and technical logs. Record who requested/performed each meaningful operation, what it affected, and when. Example events:

- `EXTRACTION_REQUESTED`, `EXTRACTION_COMPLETED`, `EXTRACTION_FAILED`
- `ITEM_CREATED`, `ITEM_UPDATED`, `ITEM_APPROVED`, `ITEM_REJECTED`, `ACTION_STATUS_CHANGED`
- `SHARE_GRANTED`, `SHARE_REVOKED`

`AuditEvent` metadata should contain only useful identifiers, revision numbers, changed field names, recipient ID for share changes, item counts or safe error codes. Use server timestamps and actor context; distinguish requester's user ID from worker/system/AI execution. Do not store full item snapshots, transcripts, credentials or prompts in audit metadata. Business mutations, revision insertion and audit event insertion are atomic in PostgreSQL. Audit events are append-only through the application; production-grade tamper resistance and retention are subsequent hardening, not claims about the MVP.

Expose an authorized meeting Activity view. Treat share recipients as read-only viewers of approved content, not readers of internal activity or source data. Technical authorization denials are security/technical telemetry rather than successful business audit events.

## 9. tRPC API and frontend

Host the internal tRPC router using the Fastify adapter, under `/trpc`. Compose typed feature routers, use Zod input/output schemas, and expose the inferred `AppRouter` type to the frontend through a type-only import. Do not import server runtime, credentials, Prisma or business services into the browser bundle. Use the official tRPC integration with TanStack Query for typed query/mutation options, polling and cache invalidation; start with non-batched HTTP requests if that simplifies debugging and per-procedure monitoring.

Build request context from the resolved demo identity. Authentication middleware is not a substitute for CASL resource checks in the business services. Map domain errors consistently to safe tRPC errors (`UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `BAD_REQUEST`, `CONFLICT`, `INTERNAL_SERVER_ERROR`), with a stable domain code and correlation/request ID where useful. Do not expose stack traces, raw provider errors or internal database content to clients.

| Proposed procedure | Kind | Purpose |
|---|---|---|
| `demo.listUsers` | Query | Demo identities (synthetic data; disabled in production) |
| `viewer.me` | Query | Resolved viewer context |
| `meetings.list` | Query | Authorized meeting list and extraction state |
| `meetings.get` | Query | Authorized metadata and result view, with appropriate DTO |
| `meetings.transcript` | Query | Owner/participant-only transcript/segments |
| `extractions.request` | Mutation | Request/retry run and immediately return persisted job ID/state; reuse matching successful/active runs |
| `extractions.get` | Query | Authorized run status, progress and safe failure message |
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

Web screens: demo identity selector; meetings list; meeting detail with extraction progress, review/edit controls and original evidence for owners and participants, owner-only share controls, and activity; My actions; a lightweight authorized text search with structured filters if time permits. Show unresolved/external assignee labels honestly with manual correction options. TanStack Query handles polling active jobs, explicit mutation errors, authorization-aware cache invalidation and identity-scoped query keys. Zustand is reserved for shared client/UI state (e.g. selected demo identity, transient UI preferences, panel/dialog state); do not mirror server records, permissions, fetch status or extraction results into Zustand. Keep form fields in React Hook Form and shareable filters/navigation in the URL where appropriate. Do not persist sensitive records, tokens, private drafts or previous users' data in browser storage; cancel in-flight queries, clear user-scoped caches and reset private UI/form state on identity switch. The server remains the sole authority. Display loading, empty, failure, retry and version-conflict states. Use the selected lightweight UI stack rather than creating a bespoke component library.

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

- Pino structured logs with correlation/request ID, job ID, event name, bounded error code and duration. Correlate API scheduling and worker execution; do not log full HTTP bodies, headers, transcripts, raw LLM outputs or credentials. Configure Pino redaction of authorization, cookies, passwords, tokens and sensitive fields; scrub provider error bodies and never serialize complete configuration objects.
- Use counters/histograms for HTTP and tRPC procedure latency/status/outcome, authorization denials, job outcomes, extraction latency, retries, chunk cache hits/resumes, budget exhaustion, model escalations, FTS tool calls/retrieved tokens and LLM calls/input/output/cached tokens. Use stable low-cardinality labels (outcome, operation/procedure name, provider/model, route template), never user/meeting/organization IDs or request input.
- API `live` checks process responsiveness; `ready` checks PostgreSQL. Because the worker owns the outbox dispatcher and Temporal starter, the API needs no RabbitMQ or Temporal credentials/connectivity, and can continue durably recording requests during a broker/workflow-service outage. Worker readiness checks PostgreSQL, RabbitMQ and Temporal. Configure bounded timeouts and shutdown behavior. Use safe Temporal workflow IDs/task outcomes and LangGraph stage metrics for correlation; do not send confidential traces to external services.
- `prom-client` instruments API and worker. Optional Compose profile `observability` adds Prometheus and Grafana; application startup must not depend on them. RabbitMQ monitoring can expose queue depth and unacked messages.
- Business audit remains in PostgreSQL and is not derived from technical logs. No distributed tracing infrastructure is necessary for the test.

### Typed environment and secrets management

Each executable owns a small `config.ts` module that reads environment variables at its startup boundary, validates them with Zod, and exports typed immutable configuration. Business modules consume parsed config rather than reading `process.env` repeatedly. Log only safe configuration validation field names/codes; never print supplied values, connection strings or complete environment/config objects. Reject invalid or missing required configuration before opening listeners or starting a worker. For the worker, require provider credentials/model configuration only when `EXTRACTOR_MODE=llm`; default to `simulated` for the one-command demo. Nest the execution budget and model-routing settings inside the validated worker config, including positive bounds and cross-field checks. Public frontend config is separate and must not import server config.

| Configuration/secret | Web bundle | API | Worker |
|---|:---:|:---:|:---:|
| Public API path/base URL | Yes | — | — |
| `APP_MODE=demo` explicit local demo flag | Public UI flag if needed (not authority) | Yes | As needed |
| `DATABASE_URL` | No | Yes | Yes |
| `RABBITMQ_URL` | No | No | Yes |
| Temporal address, namespace, task queue and optional service credentials | No | No | Yes |
| `EXTRACTOR_MODE`, provider/model settings, execution budgets | No | No | Yes |
| `LLM_API_KEY` or provider credentials | No | No | Yes (only real provider mode) |
| `LOG_LEVEL` and service-specific ports/timeouts | Public-only settings | Yes | Yes |

- `APP_MODE` controls demo behavior independently of `NODE_ENV`. A demo can use a production build of the assets, but an explicitly non-demo deployment must refuse to start with simulated authentication. Do not claim production authentication has been implemented. Authentication and authorization remain the API's responsibility.
- Commit `.env.example` and an isolated non-secret test example. Keep actual `.env`, `.env.local`, mode-specific private env overrides, secret files and generated local configuration out of Git and Docker build contexts with `.gitignore` and `.dockerignore`. Never put secrets into Dockerfile `ARG`/`ENV`, image layers, Compose YAML, frontend assets or command output. Local simulator-only Compose defaults may use clearly labeled non-secret development credentials on the internal container network so no setup or paid provider key is needed.
- Compose injects only explicitly listed service variables and secrets; do not pass an entire root `.env` into every application container. Use the same typed boundary for runtime environment injection and optional mounted Docker Secrets in Linux containers. A small server-only `readSecret` helper may support `NAME` or `NAME_FILE` (e.g. `LLM_API_KEY` / `LLM_API_KEY_FILE`), rejecting ambiguous simultaneous values and unreadable/missing files when required. Resolve only deployer-configured file paths and never accept a secret path from an API request or model output. Mounted files must not be copied into images or committed; restrict service access to the needed secrets.
- All `VITE_*` variables are public build-time browser configuration. Only allowlist necessary public settings (prefer a relative `/trpc` proxy path); no database URLs, API keys, session credentials or provider settings. Never embed private configuration in generated bundles, public source maps or response payloads.
- Gitleaks runs in CI with a pinned version, detects accidentally committed secrets and reports sanitized diagnostics; do not rely on scanning alone. CI uses isolated test credentials and the simulator. No Vault or cloud secret-manager deployment is required; production deployment could inject secrets from an external manager through this interface without changing business logic.

## 11. Deterministic development utilities and agent token budget

Provide small, reusable commands and concise diagnostics instead of repeatedly asking a coding agent to inspect whole files, manually extract data or parse noisy logs. Use standard shell tools (`rg`, `cp`/`Copy-Item`, Git) for straightforward file operations; wrap only operations that are project-specific or repeated.

| Proposed command | Result |
|---|---|
| `pnpm data:inspect` | Counts, detected formats, field/schema summaries, referential integrity warnings; no transcript dumps |
| `pnpm data:import` | Validates and upserts synthetic fixtures without overwriting business mutations |
| `pnpm db:migrate` | Applies checked-in migrations to configured local database |
| `pnpm test:auth` | Tenant/participant/share authorization tests |
| `pnpm test:api` | API integration tests against isolated test infrastructure |
| `pnpm test:extraction` | Extractor, normalization, chunking, dedup and failure tests |
| `pnpm test:integration` | Real PostgreSQL, RabbitMQ, Temporal and HTTP communication tests, isolated from demo data |
| `pnpm test:e2e` | One real-browser smoke journey against the complete simulator stack |
| `pnpm eval:extraction` | Bounded reference fixture report and token/quality comparison |
| `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` | Standard verification tasks |
| `pnpm verify` | Runs the agreed local quality gate in sequence |

These commands are planned contracts: implement and document only commands that actually exist. Provide actionable failures and an optional verbose output mode for debugging rather than hiding errors. Avoid a generic agent tool server or artificial wrapper around basic shell commands.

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

The architecture is a working specification, not a statement that these features have already been implemented or verified.
