# Seedext

Review simulated actions and decisions in French or English, check their evidence and share approved results with colleagues. Meetings start with empty results. The simulator requires no model credentials.

## Start the local demo

With Docker and Compose v2 or newer, run from the repository root.

```sh
docker compose up --build
```

Open [the workspace](http://127.0.0.1:5173) once the web service is healthy. Use `SEED_EXT_WEB_PORT` to change the host port. No host Node.js install is required for the demo.

Compose starts PostgreSQL, RabbitMQ and Temporal on its internal network. A one-shot init container deploys checked-in migrations and imports the read-only fixtures before the API starts on localhost (port 3000, configurable with `SEED_EXT_API_PORT`). No environment file or paid credentials are needed. The fixed service credentials are for this local synthetic demo only.

Inspect the import summary with `docker compose logs init`. Stop with `docker compose down` to retain the named volumes. Restarting preserves edits and revocations. Adding `--volumes` would permanently delete the project's stored data. For a fresh demo without deleting anything, stop the first stack and use a new project name, for example `docker compose -p seedext-review up --build`. Use the same `-p seedext-review` for subsequent commands.

Expect 2 organizations, 22 users, 12 meetings, 1,435 turns and 10 valid initial shares. The report counts input grants separately from newly created meetings. It rejects the cross-organization declaration from `m-010` to `u-103` and keeps `u-201`. Segment IDs are one-based within a meeting (`s1`, `s2`, …). Only unique participant names resolve. Anonymous labels stay unassigned.

## Try the workspace

The interface follows the first French or English language in your browser preferences, defaulting to English. Reload after changing preferences. Meeting content stays in its original language.

1. Choose Hugo (`u-102`) in the top right. Open the week 1 meeting (`m-001`) and start extraction. Navigate away or refresh to see persisted progress. A completed run can be reused.
2. Open source evidence on the action. Edit the title, assign it to Hugo, save and approve. Leave the decision in draft. Mark the action complete and open **My actions** to find it again.
3. Open **Share** and grant access to Antoine (`u-106`). Check **Activity** for the approval and grant.
4. Switch to Antoine and open the same meeting. Only the approved action is visible. The transcript, drafts, evidence and activity stay private.
5. Switch back to Hugo and revoke Antoine's access. Return to Antoine and try `/reunions/m-001`. Access is gone. With Inès (`u-103`), `/reunions/m-010` is also denied.

To test a conflict, open the same item for editing in two tabs as Hugo and Inès. Save different changes in sequence. The second tab keeps the unsaved text for copying and offers to discard and reload. Editing approved content returns it to draft. Access changes take effect on the server immediately. Refresh an already open recipient page to fetch the latest state.

Only the selected public demo ID is remembered in tab session storage. Anyone can switch identities. Use synthetic data only.

## Search and recovery

As Antoine, search for a word in the approved title before revocation. Repeat after revocation to confirm it disappears. As `u-101`, select transcript search and try `the` or `nous` in the bilingual meeting `m-006`. Search results, highlights and counts respect current access.

Simulation matches a small set of French phrases and cites the original turns. Some meetings yield no drafts. Try `SIMULATOR_MODE=fail-first-generation` in the shell before starting Compose, then use a fresh meeting to demonstrate explicit retry. The simulator makes no external model calls. Live quality and cost are unmeasured.

## Run the checks

Use Node.js 26, pnpm 11.25.0 and Docker Compose. Playwright uses installed Chrome on Windows. On Linux or macOS run `pnpm exec playwright install --with-deps chromium` after installing the workspace.

```sh
pnpm install --frozen-lockfile
pnpm data:inspect
pnpm verify
pnpm test:integration
pnpm test:operations
pnpm test:e2e
```

These check the original fixtures, types, lint, formatting, unit tests, production assets and builds, then run isolated real-service tests, outage recovery and the browser demo. Keep disk space and time available for Docker builds. GitHub Actions also scans Git history with Gitleaks.

## Further reading

- [Decisions](DECISIONS.md), [AI usage](AI_USAGE.md) and [next increment](NEXT.md)
- [Runbook](RUNBOOK.md) for API examples, failure modes, extraction limits, optional monitoring, host configuration and the opt-in OpenAI adapter
- [Architecture](ARCHITECTURE.md) and [implementation journal](IMPLEMENTATION_LOG.md) for the plan, test evidence and known limitations
