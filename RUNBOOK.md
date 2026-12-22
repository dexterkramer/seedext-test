# Local development and operations

Start with the [demo and verification commands](README.md). Run commands from the repository root.

## Upgrading an existing project

1. Before deploying the new images, stop new requests and let all extractions finish. Run `docker compose -p NAME exec -T postgres psql -U seedext -d seedext -c 'SELECT state, count(*) FROM "ExtractionRun" GROUP BY state'` in Bash with the existing project name. In PowerShell, pipe the single-quoted SQL into the same command without `-c`. Wait until no runs are PENDING or PROCESSING. Keep a verified database backup.
2. Run `docker compose -p NAME down` without `--volumes`. Restart with the same project and provider mode. Use `docker compose -p NAME up --build` for simulation or the [OpenAI launcher](README.md#optional-openai-extraction) with that project name. The initializer applies the migration before importing. Keep old API and worker versions offline.
3. Check `docker compose -p NAME logs init`. A full existing import should report zero newly created meetings. Reload the workspace at its root, select the demo identity again, reopen meetings and replace old bookmarks. Legacy IDs are rejected by the API. Verify previous corrections, share revocations and evidence before accepting requests.

The migration aborts on active runs. If Prisma reports a failed deployment, inspect the migration state and confirm rollback before resolving it. Preserve the volumes and backup. Downgrading the images alone cannot restore the old keys.

## Search meetings

Open **Search** as Camille Roussel (`u-101`). Choose **Transcript**, select the bilingual meeting (`m-006`) and try `the` and `nous` separately. Select a match to open its meeting. Switch to **Actions and decisions** to filter by meeting, meeting date (inclusive Paris dates), type, review state, action status or internal assignee. Text is optional for items. Try a word from an approved title as a recipient, then repeat after revocation.

`search.items` and `search.transcripts` return ranked pages, highlights and totals within current access. Only owners and participants can search transcripts. Shares expose approved items only. Structured filters live in the page URL. Search terms stay out of navigation history and clear on leaving the page. The tRPC GET request includes the terms, so avoid logging request URLs.

PostgreSQL GIN expression indexes track changes automatically. The `simple` configuration matches all entered words case-insensitively, retaining French and English stop words. Accents and inflections matter. Run `pnpm test:search` with Docker for isolated HTTP, PostgreSQL and evidence checks.

The standalone read-only evidence functions are internal. Each binding checks private access and allows three calls, up to five segments per call and 2,048 serialized UTF-8 bytes cumulatively as a conservative token estimate. Duplicate and oversized results are omitted. These limits are in memory. The simulator still processes every turn with retrieval disabled.

## Try the meeting API

This local demo lets anyone select a synthetic identity with the `x-demo-user-id` header. Keep it on localhost. The API resolves organization and role from PostgreSQL on each request. Admins have no automatic meeting access.

In the shell examples, replace `USER_UUID` with the ID of Hélène Moreau from `demo.listUsers`. Replace `MEETING_UUID` with the ID of **Point juridique** from her `meetings.list`. These values are specific to your database.

```sh
curl http://127.0.0.1:3000/trpc/demo.listUsers
curl -H "x-demo-user-id: USER_UUID" http://127.0.0.1:3000/trpc/viewer.me
curl -H "x-demo-user-id: USER_UUID" http://127.0.0.1:3000/trpc/meetings.list
curl -H "x-demo-user-id: USER_UUID" "http://127.0.0.1:3000/trpc/meetings.get?input=%7B%22meetingId%22%3A%22MEETING_UUID%22%7D"
```

For `m-010`, recipient `u-201` sees minimal metadata and approved summaries (empty on a fresh import). Change the procedure to `meetings.transcript` with the same input to see a 403. Participant `u-206` can read the transcript. Foreign user `u-103` gets 404 for both procedures, just like an unknown meeting. Missing or invalid identities get 401 on protected reads. The public demo selector returns only names and IDs.

## Try simulated extraction

Owners and participants can request extraction, check progress and retry a failed run. For example, run these commands against the local demo and repeat the status query until completion. Use Hugo Lemaire’s UUID for `OWNER_UUID` and the week 1 meeting UUID for `WEEK_UUID`.

```sh
curl -H "x-demo-user-id: OWNER_UUID" -H "content-type: application/json" -d '{"meetingId":"WEEK_UUID"}' http://127.0.0.1:3000/trpc/extraction.request
curl -H "x-demo-user-id: OWNER_UUID" "http://127.0.0.1:3000/trpc/extraction.status?input=%7B%22meetingId%22%3A%22WEEK_UUID%22%7D"
curl -H "x-demo-user-id: OWNER_UUID" "http://127.0.0.1:3000/trpc/meetings.get?input=%7B%22meetingId%22%3A%22WEEK_UUID%22%7D"
```

The request commits a run, audit event and outbox row together. Status returns the latest run or null and optionally accepts a `runId` for that meeting. Progress goes from `PENDING` through `PROCESSING` to `COMPLETED` or `FAILED`. Repeating a request for the same meeting, transcript and simulator versions reuses the run and preserves edits. Shared recipients see approved items only.

The simulator scans every segment for a small set of French phrases and creates source-linked drafts. Expect one action and one decision for `m-001`. Unmatched meetings can complete with no items. These examples demonstrate the lifecycle and do not measure extraction quality. No external model is called.

For a fresh meeting, set `SIMULATOR_MODE=fail-first-generation` in the shell before Compose startup to exercise terminal failure. POST to `/trpc/extraction.retry` with the failed run's `meetingId`, `runId` and `generation`. The same run gets a new generation and workflow ID. Stale or nonfailed retries return 409. Mode `transient` fails the first simulation attempt and lets Temporal retry automatically. The default is `success`.

### Extraction coverage and limits

Run `pnpm test:extraction` with Docker and no model key. It checks all original turns, the simulator baseline, PostgreSQL reservations and artifacts, and the HTTP → PostgreSQL → RabbitMQ → Temporal → PostgreSQL → HTTP journey. The integration cases also run in `pnpm test:integration`.

The worker keeps the full text of every utterance and uses meeting-local turn and speaker IDs. The simulator counts UTF-8 bytes as a conservative **estimate**. These numbers are neither provider token counts nor a billing benchmark. The version 1 defaults in `packages/db/src/budget.ts` allow 7,168 input units including the prefix and reserve 1,024 output units per call. The run allows 200,000 input units, 16,384 output units, 40 calls and five repeat attempts across chunks. The default simulator uses the same LangGraph orchestration with no second model.

With these limits in simulation, 11 meetings fit in one request. The 1,142 turns of `m-004` span 14 chunks, with at most one repeated turn at each boundary. An oversized turn fails without clipping. `apps/worker/test/baseline.json` records expected simulator item types, evidence and internal assignments on five representative meetings. This is a regression baseline, not a human evaluation of extraction quality.

The worker reserves input and output in PostgreSQL before a call and releases the row lock before processing. Unknown outcomes keep the reservation. Reported usage replaces the reservation when available and cached input is included once. The run's `usage` counts simulated calls, repeat attempts, unsettled reservations and validated cache hits. The simulator makes zero external calls.

Retries reuse only valid chunks matching the exact input, speaker mapping, run, tenant, meeting, transcript hash, counter, prompt/schema, model and configuration. Exact duplicates combine evidence. Unresolved assignments or dates stay separate for review. Truncated or invalid output cannot become a completed artifact. Only finalization publishes drafts. Exhausting a required extraction budget stops the run with `BUDGET_EXHAUSTED` and disables retry. An ordinary failure can be retried within the remaining budget.

**OpenAI prompt upgrades.** Finish active runs and any intended retries before moving to `extract-4`. Deploy the API and worker together. The new profile cannot resume old runs. Existing results remain visible. To try the relative deadline prompt, select a meeting without a prior run or use a fresh live project as described in the [OpenAI guide](README.md#optional-openai-extraction). The simulator still uses `rules-1`.

### Bounded model routing

LangGraph runs inside a Temporal Activity without a separate checkpoint store. PostgreSQL holds validated chunks and cumulative reservations across retries. The primary model processes every turn. After two invalid structured results on the same chunk, a configured second model can retry that chunk. Transport errors and truncation keep their existing Temporal retry path.

After exact deduplication, competing assignments or dates with the same normalized title can trigger a meeting-scoped PostgreSQL search. The worker rechecks the requester’s private access. It combines cited turns with up to three search hits, capped at ten original turns per review. A second model can confirm one existing alternative with matching evidence. Missing matches, insufficient optional budget or inconclusive reviews leave conflicting drafts for a human. Different titles are not matched semantically.

New runs allow at most three lookups, 2,048 retrieved tokens and two second-model calls across both paths. These calls also consume the overall run budget. Retrieved text counts toward model input when sent. The retrieval counter tracks the evidence allowance separately. `usage.history` records each model, routing reason, reserved or settled tokens and elapsed time on returned responses. No pricing is configured.

## Review and sharing

Run `pnpm test:api` to exercise review with deterministic actions and decisions in disposable databases. The demo importer never inserts test results.

| tRPC procedure                                 | Who can use it       | Behavior                                                                                                                 |
| ---------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `items.create`                                 | Owner or participant | Save a manual draft with optional evidence from a single turn                                                            |
| `items.update`                                 | Owner or participant | Edit content, approve or reject a result, complete or reopen an action                                                   |
| `items.revisions`, `meetings.activity`         | Owner or participant | Read item snapshots or meeting events                                                                                    |
| `shares.list`, `shares.grant`, `shares.revoke` | Owner                | Manage results-only access for same-organization nonparticipants                                                         |
| `items.myActions`                              | Selected viewer      | List assigned actions across accessible meetings, including drafts for owners and participants, excluding rejected items |

To add a missed commitment, POST to `/trpc/items.create` with the selected demo identity and the meeting UUID. Omit `segmentId` for an unlinked draft. For a decision, use `DECISION` and omit assignment and due date. After an ambiguous network failure, reload the meeting before resubmitting to avoid duplicate drafts.

```json
{
  "meetingId": "<meeting UUID>",
  "segmentId": "s5",
  "fields": { "kind": "ACTION", "title": "Send the team contribution" }
}
```

Use the version returned by `meetings.get` as `expectedVersion` when posting JSON to `/trpc/items.update`. For example, replace the meeting UUID, item ID and version below with a current action.

```json
{
  "meetingId": "MEETING_UUID",
  "itemId": "action",
  "expectedVersion": 1,
  "change": { "type": "edit", "fields": { "kind": "ACTION", "title": "Send the agenda" } }
}
```

Stale writes return HTTP 409. Reload before reapplying a correction. Content edits return results to draft and hide them from recipients until reapproved. Completion is independent of approval. Assignment accepts an internal user ID, a label or null and never grants access. Unchanged edits and duplicate grants or revocations create no additional history.

## Local verification

Use Node.js 26 (also supports Node 24.13+ on the 24.x line), pnpm 11.25.0 and Git. Run from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm data:inspect
pnpm verify
pnpm test:integration
```

`pnpm verify` runs type checking, lint, formatting, unit and HTTP tests, the production asset scan and builds. `pnpm data:inspect` validates the original checksum and fixture relationships without a database. `pnpm test:integration` requires Docker and creates a separate Compose project, PostgreSQL volume and ephemeral loopback port per suite. It tests migrations, ingestion, integrity, rollback, readiness and authorized HTTP reads, then removes only the test resources.

Run `pnpm test:e2e` for one Playwright journey on a fresh Compose project with temporary loopback ports. On Windows it uses installed Chrome. Elsewhere install Chromium first with `pnpm exec playwright install chromium`. The test removes its own volumes and locally built images. Keep disk space available for Docker builds.

For focused checks, run `pnpm test:auth` for policy and contract tests or `pnpm test:api` for the HTTP authorization suite against PostgreSQL. `pnpm test:web` runs the live React test included in `pnpm test:integration`. It uses jsdom and real HTTP, PostgreSQL, RabbitMQ, Temporal and a simulator worker in an isolated test stack. Component tests in `pnpm verify` cover delayed responses during viewer changes, empty lists and offline recovery.

## Inspect health and extraction

The API and worker have separate operations listeners on container loopback ports 9101 and 9102 respectively. Neither port is published. For host development, keep `OPS_HOST` on loopback and use `OPS_PORT` to override a port. Use `/health/live` for liveness and `/health/ready` for readiness. Readiness returns 503 on dependency failure. The API needs PostgreSQL. The worker also checks its RabbitMQ consumer and Temporal namespace.

```sh
docker compose exec worker node -e "fetch('http://127.0.0.1:9102/metrics').then(r=>r.text()).then(console.log)"
docker compose logs api worker
```

For a newly queued extraction, match the API log's `reqId` to the worker's `correlationId` on `workflow.start`. Follow its `workflowId` through Activity attempts. A repeated request can return an existing run. Use `runId` to find the original request in that case.

To collect metrics locally, start the optional profile. Stop it with the matching second command when finished.

```sh
docker compose -f compose.yaml -f compose.observability.yaml --profile observability up --build -d
docker compose -f compose.yaml -f compose.observability.yaml --profile observability down
```

Only the overlay opens the operations listeners to the Compose network. Prometheus scrapes every 10 seconds. [Grafana](http://127.0.0.1:3300) has an anonymous viewer and a provisioned Seedext data source. Keep it local on a trusted machine. Override its loopback port with `SEED_EXT_GRAFANA_PORT`. No custom dashboards are installed. Try the [target check](http://127.0.0.1:3300/api/datasources/proxy/uid/seedext/api/v1/query?query=up) or replace `up` with `seedext_dependency_up` to distinguish a failed scrape from a dependency outage.

- `seedext_extraction{measure="outbox_pending"}` shows queued publications. Job and token gauges reflect the database at the last successful check. Check dependency health before using them and avoid summing identical snapshots across workers.
- `seedext_operation_seconds` tracks HTTP, procedure, workflow and extraction timings. Histograms, `seedext_access_denials_total` and `seedext_activity_retries_total` reset on process restart.

Run `pnpm test:operations` to verify monitoring, outages, recovery, rate limits and shutdown on an isolated Docker project.

## Verify messaging

Run `docker compose exec worker node apps/worker/dist/index.js --check` to check the outbox table, broker topology and Temporal namespace. The API only needs PostgreSQL. Run `pnpm test:messaging` for the isolated messaging and worker readiness tests included in `pnpm test:integration`.

One dispatcher publishes pending rows as persistent `extraction.requested` events containing only run ID, generation and correlation ID. It marks publication after a routed broker confirmation and reconnects on failure. A crash before the update can cause duplicate delivery. The receiver uses a stable run/generation key and requires an idempotent starter.

The consumer checks the outbox and generation, then ACKs after Temporal accepts the workflow or confirms a matching existing execution. Invalid messages and exhausted starts go to `seedext.extraction.start.dead`. A pending run with three failed initiation attempts becomes `FAILED` with `START_FAILED`. Retry through the API. Treat dead letters as untrusted. A prolonged database outage during terminal failure reporting can leave a stale run requiring manual reconciliation.

## Verify Temporal

Run `pnpm test:temporal` for the real server, client and worker suite included in `pnpm test:integration`. It uses a fresh Compose project and unique task queue, simulates transient and persistent failures, checks timeouts and duplicate starts, and replaces the worker and restarts the server during a retry.

Compose runs the headless Temporal development server with a separate SQLite file in the `temporaldata` volume. This single-node setup is for local use only. The worker polls `seedext-extraction` in the default namespace and drains on shutdown. Temporal Activities prepare, simulate, consolidate and finalize the run. Only execution identifiers cross the workflow boundary. PostgreSQL holds the candidate content, drafts, sources, revisions and business audit.

## Run outside Compose

For a separate local PostgreSQL database set `DATABASE_URL` or `DATABASE_URL_FILE` in the shell, then run `pnpm db:migrate` and `pnpm data:import`. The API requires the same database setting. The Compose database has no published host port.

Set `APP_MODE=demo` explicitly before starting the API, even for a production build. Use `$env:APP_MODE = 'demo'` in PowerShell or `export APP_MODE=demo` in a POSIX shell. See `.env.example` and `.env.test.example` for process settings. The server does not load files automatically. Tests inject their own settings and use ephemeral HTTP ports.

| Command           | Expected result                                            |
| ----------------- | ---------------------------------------------------------- |
| `pnpm dev:web`    | Vite serves the workspace and proxies tRPC to the API.     |
| `pnpm dev:api`    | Fastify listens on `127.0.0.1:3000` by default.            |
| `pnpm dev:worker` | Runs the dispatcher, workflow starter and Temporal worker. |

The worker needs the migrated database setting and a separate RabbitMQ instance via `RABBITMQ_URL` or `RABBITMQ_URL_FILE`. Set `TEMPORAL_ADDRESS` (host:port), `TEMPORAL_NAMESPACE` and `TEMPORAL_TASK_QUEUE` for a reachable Temporal instance. Compose keeps the broker and Temporal ports internal. Use separate terminals for each process. Stop them with Ctrl+C. Each command builds shared packages first. Restart after editing shared code.

Try these public diagnostics in a browser.

- [Liveness](http://127.0.0.1:3000/health/live) returns `{"status":"ok"}`.
- [Readiness](http://127.0.0.1:3000/health/ready) checks the organization table through Prisma and returns 503 when unavailable.
- [tRPC ping](http://127.0.0.1:3000/trpc/ping?input=%7B%22message%22%3A%22ping%22%7D) returns `pong` and the server-generated `x-request-id`.

The API limits registered routes to 120 requests per IP per minute by default. Each viewer also gets 60 searches and 12 extraction starts or retries per minute. Limits are held in memory per process. No cross-origin access is enabled. The web build accepts only the relative `VITE_API_PATH=/trpc`. Vite proxies this path to the API service in Compose and to `http://127.0.0.1:3000` in host development.

### Optional OpenAI adapter

For Docker Desktop, follow the [Windows and macOS launchers, usage report and recovery steps](README.md#optional-openai-extraction). The override selects the live profile on both services. The secret comes from the launcher's temporary environment. Use the same Compose project name when stopping or resuming a session.

Compose and local processes default to simulation. Run `pnpm test:extraction` with Docker to exercise LangChain and the OpenAI SDK against a fake HTTP transport, including a real Temporal retry and PostgreSQL accounting. No API key or live provider is needed.

Live mode incurs charges and sends compact transcript turns to OpenAI. Use only separately authorized synthetic input in an isolated local stack. Anyone with demo access can switch users and trigger extraction. Keep the demo private. To opt in outside Compose, follow these steps.

1. Set `EXTRACTOR_MODE=llm` in both API and worker processes. This selects the run profile. Mismatched workers fail closed. Keep simulators and live workers on separate databases, queues and Temporal task queues.
2. In the **worker only**, set `LLM_MODEL=gpt-6-luna` and exactly one of `LLM_API_KEY` or `LLM_API_KEY_FILE`. Keep secrets outside the repository. The adapter accepts gpt-6-luna and the GPT-4.1 and GPT-4o families. Luna uses Chat Completions with reasoning effort set to none and a completion token limit. Local o200k counts are estimates. Use provider-reported usage for comparisons. Check model availability before use. Optionally set `LLM_ESCALATION_MODEL` to a distinct supported model such as `gpt-4.1` for bounded review. Leaving it unset or equal to the primary keeps single-model extraction.
3. Keep tracing disabled. `LLM_PROMPT_CACHE=off` omits cache hints. Opting in with `on` sends a stable prefix key for GPT-4.1 only. A hint does not guarantee a cache hit or control provider retention.

For a complete response marked `invalid`, inspect the [m-004 ledger query](scripts/openai/m004.sql). The optional `rejection` field identifies the first failing check. Older rows have no diagnostic. Match the one-based call number with the worker's `extraction.validation_failed` event (zero-based `chunkIndex`). The worker counter `seedext_extraction_validation_failures_total{code="..."}` resets on restart. The database is authoritative. Never attach rejected content or Zod messages to diagnostics.

- `UNKNOWN_SOURCE` means a turn is outside the supplied set. `UNSUPPORTED_SPEAKER` means the assignee did not speak in the cited turns. `UNSUPPORTED_DATE` means the ISO date was absent from those turns.
- Schema and format codes describe structural violations. `RESOLUTION_FAILED` covers unexpected resolver errors. Truncation, quota and SDK failures before a complete response are separate outcomes.

From `extract-3` onward, an invalid or unsupported supplied deadline on an otherwise valid action becomes null. Check `dropped_dates` in the SQL report, the worker event `extraction.dates_dropped`, or `seedext_extraction_dropped_dates_total` by reason. Counts distinguish invalid values from valid dates absent from the cited turns. The values themselves are never included. A missing required field, unknown source or unsubstantiated speaker still rejects the response. Historic runs retain their original diagnostics.

Each model call has a seven-second timeout and no SDK retries. Temporal manages retries. The ledger records the selected model, reported input (including any reported cached portion) and output. Missing usage falls back to estimates. When parsing or transport fails before usage reaches the adapter, the full reservation remains charged. The graph controls read-only evidence access. Models cannot execute tools. See the [Luna benchmark](BENCHMARK.md) for one live sample. For a different model use a fresh Compose project to isolate pinned runs and artifacts.

Compose builds separate targets for init, API, worker and web. Each runs separately as a non-root user with its own environment. The local demo uses Vite preview to serve the compiled web assets. Use production hosting before external deployment.

### Manual PowerShell startup

If local scripts are disabled, the equivalent commands below run interactively from the repository root. Leave your execution policy unchanged. Choose a dedicated live project and stop the previous stack before switching. Change `$project` to resume an existing live project. Never paste the key into the command text.

```powershell
$project = 'seedext-openai'
$previous = $env:SEEDEXT_OPENAI_KEY
$secret = Read-Host 'OpenAI API key (hidden)' -AsSecureString
try {
    $env:SEEDEXT_OPENAI_KEY = [System.Net.NetworkCredential]::new('', $secret).Password
    if ([string]::IsNullOrWhiteSpace($env:SEEDEXT_OPENAI_KEY) -or $env:SEEDEXT_OPENAI_KEY -match '\s') {
        throw 'Enter a nonempty key without whitespace.'
    }
    docker compose -p $project -f compose.yaml -f compose.openai.yaml up --build -d --wait
    if ($LASTEXITCODE -ne 0) { throw 'Compose startup failed.' }
} finally {
    $env:SEEDEXT_OPENAI_KEY = $previous
    $secret.Dispose()
    Remove-Variable previous, secret
}
```
