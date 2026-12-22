# Seedext

> **Quick start — No API key required**
>
> With Docker and Compose v2 or newer, run this command from the repository root.
>
> ```sh
> docker compose up --build
> ```
>
> Once the web service is healthy, open [the workspace](http://127.0.0.1:5173).
>
> The default deterministic simulator lets you extract, review, correct and share results without external credentials or paid services. To use a real model, follow the [optional OpenAI instructions for Windows and macOS](#optional-openai-extraction).

[Five-minute guide](#five-minute-reviewer-guide) · [Simulator baseline](#simulator-baseline) · [Architecture diagram](#how-extraction-works) · [Checks](#run-the-checks)

## Start the local demo

Use `SEED_EXT_WEB_PORT` to change the host port. No host Node.js install is required for the demo.

Compose starts PostgreSQL, RabbitMQ and Temporal on its internal network. A one-shot init container deploys checked-in migrations and imports the read-only fixtures before the API starts on localhost (port 3000, configurable with `SEED_EXT_API_PORT`). No environment file or paid credentials are needed. The fixed service credentials are for this local synthetic demo only.

Inspect the import summary with `docker compose logs init`. Stop with `docker compose down` to retain the named volumes. Restarting preserves edits and revocations. Adding `--volumes` would permanently delete the project's stored data. For a fresh demo without deleting anything, stop the first stack and use a new project name, for example `docker compose -p seedext-review up --build`. Use the same `-p seedext-review` for subsequent commands.

Expect 2 organizations, 22 users, 12 meetings, 1,435 turns and 10 valid initial shares. The report counts input grants separately from newly created meetings. It rejects the cross-organization declaration from `m-010` to `u-103` and keeps `u-201`. Segment IDs are one-based within a meeting (`s1`, `s2`, …). Only unique participant names resolve. Anonymous labels stay unassigned.

**Upgrading an existing project?** Follow the [UUID migration steps](RUNBOOK.md#upgrading-an-existing-project) before starting. The labels in this guide (such as `m-004` and `u-102`) identify rows in the source files. Choose people by name and meetings by title. The app uses database-specific UUIDs in links and API requests. A reimport keeps these UUIDs. A fresh database generates new ones.

## Five-minute reviewer guide

Start with a fresh simulator project. The browser selects French or English automatically. Use the names and meeting titles below. The IDs in parentheses refer to the fixtures.

| Step                | What to do                                                                                                                                          | What to check                                                                                                     |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 1 · Extract         | As **Hugo Lemaire**, open **Point hebdo – mission Albane (semaine 1)** (`m-001`). Copy the URL, check **Simulator** and click **Start extraction**. | Refresh the page. One draft action and one draft decision appear. Open **Extraction details** to inspect the run. |
| 2 · Review          | Open the action’s source evidence. Edit its title, assign it to Hugo, save and approve it. Leave the decision in draft.                             | Mark the action complete. Find it under **My actions**, then return to the meeting.                               |
| 3 · Share           | Grant **Antoine Perrin** access via **Share**. Check **Activity**, then switch to Antoine and open the meeting.                                     | Antoine sees only the approved action. The transcript, evidence, activity and extraction details stay private.    |
| 4 · Revoke          | Switch back to Hugo, revoke Antoine’s access, then switch to Antoine and reopen the saved URL.                                                      | The meeting is unavailable. Access changes apply immediately on the server. Refresh any previously open view.     |
| 5 · Check isolation | As **Bruno Lacroix**, copy the URL of **Point juridique** (`m-010`). Switch to **Inès Benali** (`u-103`) and open that URL.                         | The meeting stays unavailable despite the cross-organization share in the source files.                           |

**Optional conflict test.** Open the same action for editing in two tabs as Hugo and Inès. Save different changes in sequence. The second tab keeps the unsaved text for copying and offers to discard and reload. Editing approved content returns it to draft.

Only the selected public demo ID is remembered in tab session storage. Anyone can switch identities. Use synthetic data only.

## Recover a missed action or decision

As an owner or participant, open a meeting and choose **Add action** or **Add decision**. You can do this before extraction, while it runs, or after it finishes. To cite a passage, expand **Use as source** under a transcript turn and choose the item type there. The link stays private. Write a title and optional description in your own words. For an action, you can also set an assignee and due date.

Choose **Save draft**. Reviewers see **Added manually** and can verify the source, edit, approve or reject the draft. Only approved content reaches shared recipients. Assignment alone grants no access. Saving a draft makes no model call. Later extraction leaves manual work intact and may suggest a duplicate, which reviewers can reject.

Try this with Camille Roussel on `m-006`. Use the fifth turn as the source for an action about sending the team's contribution on Friday. Reload and check **Source evidence**. The simulator misses that commitment.

## Simulator baseline

The simulator matches a small set of French phrases. These [regression expectations](apps/worker/test/baseline.json) describe a fresh extraction. They do not measure live model accuracy. A completed run can be reused.

| Meeting                          | Select this owner | What to look for                                    | Actions | Decisions |
| -------------------------------- | ----------------- | --------------------------------------------------- | ------: | --------: |
| `m-001` · Point hebdo, semaine 1 | Hugo Lemaire      | Evidence on turns `s20` and `s6`                    |       1 |         1 |
| `m-004` · Atelier client         | Hugo Lemaire      | 125 minutes, 14 validated chunks, action on `s1141` |       1 |         0 |
| `m-006` · Comité de direction    | Camille Roussel   | French and English turns preserved                  |       1 |         0 |
| `m-008` · Point quotidien        | Clara Dumont      | Successful extraction with no results               |       0 |         0 |
| `m-012` · Enregistrement importé | Fatou Diallo      | Anonymous speaker, no inferred account              |       1 |         0 |

Owners and participants can expand **Extraction details** after success or failure. Duration covers the latest processing attempt. Usage spans retries. Simulator token counts are conservative estimates with zero external calls. OpenAI totals include only reported input and output, counting cached input once. Missing reports are flagged. An empty usage record means no measurement is available.

## How extraction works

```mermaid
flowchart TD
  UI[React workspace] -->|tRPC requests and status polling| API[Fastify API + CASL]
  API -->|Authorized reads and writes| DB[(PostgreSQL + full-text search)]
  DB -->|Transactional outbox| Dispatcher[Outbox dispatcher]
  Dispatcher -->|Run ID and generation| MQ[RabbitMQ]
  MQ --> Starter[Workflow starter]
  Starter -->|Idempotent start| Temporal[Temporal]
  Temporal -->|Schedules and retries| Worker[Worker activities]
  Worker --> Graph[Bounded LangGraph]
  Graph --> Sim[Simulator by default]
  Graph -->|Optional| LC[LangChain + OpenAI]
  Worker -->|Validated chunks, usage and drafts| DB
```

The API commits the run and its outbox event together. The starter acknowledges the message once Temporal accepts the workflow. The dispatcher, starter and activities run in the worker service. PostgreSQL holds the business state shown to reviewers. See [architecture](ARCHITECTURE.md) for boundaries and failure handling.

## Search and recovery

During step 3, search as Antoine for a word in the approved title before revocation. Repeat after revocation to confirm it disappears. As Camille Roussel (`u-101`), select transcript search and try `the` or `nous` in the bilingual meeting `m-006`. Search results, highlights and counts respect current access.

Try `SIMULATOR_MODE=fail-first-generation` in the shell before starting Compose, then use a fresh meeting to demonstrate explicit retry. The simulator makes no external model calls. See the [five-meeting Luna benchmark](BENCHMARK.md) for measured usage, recovery and limitations.

## Optional OpenAI extraction

The simulator above remains the default. For live extraction, use Docker Desktop with Linux containers and current Docker Compose. Both launchers use the same [Compose override](compose.openai.yaml) and default to `gpt-6-luna` without a second model. Run commands from the repository root.

**Before starting**, use a dedicated [OpenAI project key](https://platform.openai.com/api-keys) with permission to write Chat Completions, access to the selected model and an available [API balance](https://platform.openai.com/settings/organization/billing/overview). Live extraction sends compact transcript turns to OpenAI and can incur charges, including retries. Anyone with access to this local demo can switch identities and request extraction. Use only authorized synthetic data on a trusted machine.

### 1. Choose one project

Run `docker compose ls -a`. If a simulator is using ports 5173 and 3000, stop it first with `docker compose down` from its checkout. For a named project use `docker compose -p NAME down` with its actual name. Leave out `--volumes` to keep data.

The launchers default to a separate project called `seedext-openai` on the **same ports**. Only one stack needs to run. This keeps the simulator database, queue and workflow history separate. To resume an existing **live** project, pass its name as shown below and substitute that name in all later commands. Never switch an existing simulator project to a live worker.

### 2. Run the launcher for your system

**Windows · PowerShell**

```powershell
.\scripts\openai\start.ps1
```

**macOS · Terminal**

```bash
bash scripts/openai/start.sh
```

For an existing live project named `seedext`, use `.\scripts\openai\start.ps1 -Project seedext` on Windows or `bash scripts/openai/start.sh seedext` on macOS instead. If updating a running live stack or rotating the key, first let pending jobs finish and run `docker compose -p seedext down` using the correct project name.

Paste the key **only at the hidden prompt** and press Enter. The script runs Compose with `compose.yaml` and `compose.openai.yaml`, builds the images and waits for readiness. Compose mounts the key only in the worker at `/run/secrets/openai_key`. The launcher uses a temporary environment variable and writes no key file. Keep keys out of commands, source files, `.env`, logs and browser settings. On Windows, if local policy blocks scripts, review [the launcher](scripts/openai/start.ps1) and use the [manual PowerShell instructions](RUNBOOK.md#manual-powershell-startup).

### 3. Verify and extract

```sh
docker compose -p seedext-openai ps -a
docker compose -p seedext-openai logs --tail 30 worker
```

Expect a successful initializer, six healthy services and a `worker.ready` event with `"mode":"llm"`. Readiness checks infrastructure. Only a provider call can confirm that inference is available.

Open [the workspace](http://127.0.0.1:5173), select **Hugo Lemaire** (`u-102`) and open **Atelier client – revue des processus logistiques (Groupe Albane)** (`m-004`) in the same tab. Click **Start extraction** once. Check the drafts and their source evidence before approval. The live results can differ from the simulator. The simulator produces one action citing `s1141` and no decisions here.

### 4. Inspect usage or recover

Open **Extraction details** for model names, call attempts, validated chunks and token totals. For per-call usage, run the read-only report for `m-004`.

**Windows**

```powershell
Get-Content -Raw .\scripts\openai\m004.sql | docker compose -p seedext-openai exec -T postgres psql -U seedext -d seedext
```

**macOS**

```bash
docker compose -p seedext-openai exec -T postgres psql -U seedext -d seedext < scripts/openai/m004.sql
```

- `reported_total` adds reported input and output tokens. Cached input is already included. `budget_input` and `budget_output` include reservations. An `unsettled` call can have unknown usage. Check [provider usage](https://platform.openai.com/usage) for billing. Simulator counts are byte estimates.
- On **provider quota exhausted**, check the API balance and spending limits before choosing **Retry extraction**. A billing rejection stops automatic model retries. Temporary throttling still gets bounded retries. An exhausted internal run budget blocks retry. Earlier generic failures keep their original message.
- Completed runs are reused. Changing the key or model alone will not rerun them. To repeat from scratch, stop the stack and use a new live project name. Preserve the earlier volumes for comparison.

### 5. Stop or return to simulation

Run `docker compose -p seedext-openai down` to stop the live project and remove its containers. Its database remains available for the next launch. Supply the key again at the next prompt. Use `docker compose up --build` for the simulator under its original, distinct project name. If the default project name already belongs to a live stack, use `docker compose -p seedext-sim up --build` instead.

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
