FROM node:24-bookworm-slim AS build
WORKDIR /workspace
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/* \
    && npm install -g pnpm@11.25.0
COPY . .
RUN pnpm install --frozen-lockfile && pnpm build

FROM scratch AS web
COPY --from=build /workspace/apps/web/dist /

FROM build AS init
USER node
CMD ["sh", "-ec", "node packages/db/dist/cli.js migrate && node packages/db/dist/cli.js import"]

FROM build AS worker
USER node
CMD ["node", "apps/worker/dist/index.js"]

FROM build AS api
USER node
ENV API_HOST=0.0.0.0
EXPOSE 3000
CMD ["node", "apps/api/dist/index.js"]
