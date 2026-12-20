# Seedext

M07 runs PostgreSQL 17, the meeting API with collaborative review, sharing and audit history, RabbitMQ 4, an outbox dispatcher and a standalone Temporal workflow. The web scaffold remains standalone. Extraction is pending, so a fresh import contains meetings and transcripts with empty result lists.

## Start the local demo

With Docker and Compose v2 or newer, run from the repository root.

```sh
docker compose up --build
```

Compose starts PostgreSQL, RabbitMQ and Temporal on its internal network. A one-shot init container deploys checked-in migrations and imports the read-only fixtures before the API starts on localhost (port 3000, configurable with `SEED_EXT_API_PORT`). No environment file or paid credentials are needed. The fixed service credentials are for this local synthetic demo only.

Inspect the import summary with `docker compose logs init`. Stop with `docker compose down` to retain the named volumes. Restarting preserves edits and revocations. Each new meeting and its initial relationships are created once in the import transaction. Existing meetings are skipped after tenant and transcript hash checks, so the importer does not repair missing relationships.

Expect 2 organizations, 22 users, 12 meetings, 1,435 turns and 10 valid initial shares. The report counts input grants separately from newly created meetings. It rejects the cross-organization declaration from `m-010` to `u-103` and keeps `u-201`. Segment IDs are one-based within a meeting (`s1`, `s2`, …). Only unique participant names resolve. Anonymous labels stay unassigned.

## Try the meeting API

This local demo lets anyone select a synthetic identity with the `x-demo-user-id` header. Keep it on localhost. The API resolves organization and role from PostgreSQL on each request. Admins have no automatic meeting access.

```sh
curl http://127.0.0.1:3000/trpc/demo.listUsers
curl -H "x-demo-user-id: u-201" http://127.0.0.1:3000/trpc/viewer.me
curl -H "x-demo-user-id: u-201" http://127.0.0.1:3000/trpc/meetings.list
curl -H "x-demo-user-id: u-201" "http://127.0.0.1:3000/trpc/meetings.get?input=%7B%22meetingId%22%3A%22m-010%22%7D"
```

For `m-010`, recipient `u-201` sees minimal metadata and approved summaries (empty on a fresh import). Change the procedure to `meetings.transcript` with the same input to see a 403. Participant `u-206` can read the transcript. Foreign user `u-103` gets 404 for both procedures, just like an unknown meeting. Missing or invalid identities get 401 on protected reads. The public demo selector returns only names and IDs.

## Review and sharing

Run `pnpm test:api` to exercise review with deterministic actions and decisions in disposable databases. The demo importer never inserts test results.

| tRPC procedure                                 | Who can use it       | Behavior                                                                                                                 |
| ---------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `items.update`                                 | Owner or participant | Edit content, approve or reject a result, complete or reopen an action                                                   |
| `items.revisions`, `meetings.activity`         | Owner or participant | Read item snapshots or meeting events                                                                                    |
| `shares.list`, `shares.grant`, `shares.revoke` | Owner                | Manage results-only access for same-organization nonparticipants                                                         |
| `items.myActions`                              | Selected viewer      | List assigned actions across accessible meetings, including drafts for owners and participants, excluding rejected items |

Use the version returned by `meetings.get` as `expectedVersion` when posting JSON to `/trpc/items.update`. For example, replace the item ID and version below with a current action.

```json
{
  "meetingId": "m-005",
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

For focused checks, run `pnpm test:auth` for policy and contract tests or `pnpm test:api` for the HTTP authorization suite against PostgreSQL.

## Verify messaging

Run `docker compose exec worker node apps/worker/dist/index.js --check` to check the outbox table, broker topology and Temporal namespace. The API only needs PostgreSQL. Run `pnpm test:messaging` for the isolated messaging and worker readiness tests included in `pnpm test:integration`.

One dispatcher publishes pending rows as persistent `extraction.requested` events containing only run ID, generation and correlation ID. It marks publication after a routed broker confirmation and reconnects on failure. A crash before the update can cause duplicate delivery. The receiver uses a stable run/generation key and requires an idempotent starter.

The starter is a test stub only. Compose leaves events queued until workflow initiation is integrated. The test consumer ACKs after acceptance and dead-letters invalid messages or failures after three attempts per delivery. Treat the contents of `seedext.extraction.start.dead` as untrusted. Replay is manual.

## Verify Temporal

Run `pnpm test:temporal` for the real server, client and worker suite included in `pnpm test:integration`. It uses a fresh Compose project and unique task queue, simulates transient and persistent failures, checks timeouts and duplicate starts, and replaces the worker and restarts the server during a retry.

Compose runs the headless Temporal development server with a separate SQLite file in the `temporaldata` volume. This single-node setup is for local use only. The worker polls `seedext-probe` in the default namespace and drains on shutdown. The standalone workflow calls one fake Activity and returns the probe ID and attempt number. It has no connection to the RabbitMQ consumer or meeting data.

## Run outside Compose

For a separate local PostgreSQL database set `DATABASE_URL` or `DATABASE_URL_FILE` in the shell, then run `pnpm db:migrate` and `pnpm data:import`. The API requires the same database setting. The Compose database has no published host port.

Set `APP_MODE=demo` explicitly before starting the API, even for a production build. Use `$env:APP_MODE = 'demo'` in PowerShell or `export APP_MODE=demo` in a POSIX shell. See `.env.example` and `.env.test.example` for process settings. The server does not load files automatically. Tests inject their own settings and use ephemeral HTTP ports.

| Command           | Expected result                                              |
| ----------------- | ------------------------------------------------------------ |
| `pnpm dev:web`    | Vite serves a minimal React page at the local URL it prints. |
| `pnpm dev:api`    | Fastify listens on `127.0.0.1:3000` by default.              |
| `pnpm dev:worker` | Runs the dispatcher and Temporal probe worker.               |

The worker needs the migrated database setting and a separate RabbitMQ instance via `RABBITMQ_URL` or `RABBITMQ_URL_FILE`. Set `TEMPORAL_ADDRESS` (host:port), `TEMPORAL_NAMESPACE` and `TEMPORAL_TASK_QUEUE` for a reachable Temporal instance. Compose keeps the broker and Temporal ports internal. Use separate terminals for each process. Stop them with Ctrl+C. Each command builds shared packages first. Restart after editing shared code.

Try these public diagnostics in a browser.

- [Liveness](http://127.0.0.1:3000/health/live) returns `{"status":"ok"}`.
- [Readiness](http://127.0.0.1:3000/health/ready) checks the organization table through Prisma and returns 503 when unavailable.
- [tRPC ping](http://127.0.0.1:3000/trpc/ping?input=%7B%22message%22%3A%22ping%22%7D) returns `pong` and the server-generated `x-request-id`.

The API limits registered routes to 120 requests per IP per minute by default, in memory per process. No cross-origin access is enabled. The web build accepts only the relative `VITE_API_PATH=/trpc`. The page does not call the API yet.

The worker defaults to `EXTRACTOR_MODE=simulated`. The `llm` setting validates `LLM_MODEL` and exactly one of `LLM_API_KEY` or `LLM_API_KEY_FILE` (a runtime-mounted file). No provider calls are implemented. Keep secret files outside the repository.

The development images retain build tools and run as a non-root user. The web target contains static assets only.

The original synthetic inputs remain under `seedext-exercice-data/`. Keep private correspondence out of any archive, including when packaging the working tree manually.
