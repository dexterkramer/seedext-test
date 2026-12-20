FROM node:24-bookworm-slim AS build
WORKDIR /workspace
RUN npm install -g pnpm@11.25.0
COPY . .
RUN pnpm install --frozen-lockfile && pnpm build

FROM scratch AS web
COPY --from=build /workspace/apps/web/dist /

FROM build AS worker
USER node
CMD ["node", "apps/worker/dist/index.js"]

FROM build AS api
USER node
ENV API_HOST=0.0.0.0
EXPOSE 3000
CMD ["node", "apps/api/dist/index.js"]
