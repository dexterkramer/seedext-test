# Seedext

M01 provides a runnable TypeScript workspace. Meeting review, persistence, authentication and background processing are still pending.

## Local verification

Use Node.js 26 (also supports Node 24.13+ on the 24.x line), pnpm 11.25.0 and Git. Run from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm verify
```

The verification script runs type checking, ESLint, Prettier, the original fixture checks, Vitest smoke tests and all workspace builds. No credentials or external services are needed for testing. Run `pnpm test` for tests alone or `node --test checks/m00.mjs` for the read-only fixture checks.

## Run each scaffold

| Command           | Expected result                                                                  |
| ----------------- | -------------------------------------------------------------------------------- |
| `pnpm dev:web`    | Vite serves a minimal React page at the local URL it prints.                     |
| `pnpm dev:api`    | Fastify listens on `127.0.0.1:3000`. Requests return 404 until routes are added. |
| `pnpm dev:worker` | Prints `worker scaffold ready` and exits.                                        |

Use separate terminals for the web and API processes. Stop them with Ctrl+C. Each command builds the shared contracts first. Restart after editing contracts.

The original synthetic inputs remain under `seedext-exercice-data/`. Keep private correspondence out of any archive, including when packaging the working tree manually.
