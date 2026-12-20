# Seedext

M02 provides a demo-only API shell, a React page and a one-shot worker. Meeting review, persistence, authentication and background processing are still pending.

## Local verification

Use Node.js 26 (also supports Node 24.13+ on the 24.x line), pnpm 11.25.0 and Git. Run from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm verify
```

The verification script runs type checking, ESLint, Prettier, the original fixture checks, Vitest smoke tests and all workspace builds. No credentials or external services are needed for testing. Run `pnpm test` for tests alone or `node --test checks/m00.mjs` for the read-only fixture checks.

## Run locally

Set `APP_MODE=demo` explicitly before starting the API, even for a production build. Use `$env:APP_MODE = 'demo'` in PowerShell or `export APP_MODE=demo` in a POSIX shell. See `.env.example` and `.env.test.example` for process settings. The server does not load files automatically. Tests inject their own settings and use ephemeral HTTP ports.

| Command           | Expected result                                              |
| ----------------- | ------------------------------------------------------------ |
| `pnpm dev:web`    | Vite serves a minimal React page at the local URL it prints. |
| `pnpm dev:api`    | Fastify listens on `127.0.0.1:3000` by default.              |
| `pnpm dev:worker` | Prints `worker scaffold ready` and exits.                    |

Use separate terminals for the web and API processes. Stop them with Ctrl+C. Each command builds shared packages first. Restart after editing shared code.

Try these public diagnostics in a browser.

- [Liveness](http://127.0.0.1:3000/health/live) returns `{"status":"ok"}`.
- [tRPC ping](http://127.0.0.1:3000/trpc/ping?input=%7B%22message%22%3A%22ping%22%7D) returns `pong` and the server-generated `x-request-id`.

The API limits registered routes to 120 requests per IP per minute by default, in memory per process. No cross-origin access is enabled. The web build accepts only the relative `VITE_API_PATH=/trpc`. The page does not call the API yet.

The worker defaults to `EXTRACTOR_MODE=simulated`. The `llm` setting validates `LLM_MODEL` and exactly one of `LLM_API_KEY` or `LLM_API_KEY_FILE` (a runtime-mounted file). No provider calls are implemented. Keep secret files outside the repository.

## Initial container builds

```sh
docker build --target api -t seedext-m02-api:local .
docker run --rm -e APP_MODE=demo -p 127.0.0.1:3000:3000 seedext-m02-api:local
docker build --target worker -t seedext-m02-worker:local .
docker run --rm seedext-m02-worker:local
docker build --target web -t seedext-m02-web:local .
```

The API and worker development images retain build tools and run as a non-root user. The web target contains static assets only. Compose and service readiness checks come later.

The original synthetic inputs remain under `seedext-exercice-data/`. Keep private correspondence out of any archive, including when packaging the working tree manually.
