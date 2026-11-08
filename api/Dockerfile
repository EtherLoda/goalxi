# syntax=docker/dockerfile:1
#
# GoalXI API image.
#
# Build context is the REPOSITORY ROOT, not `api/`. The service depends on
# `@goalxi/database` and `@goalxi/logger` via `workspace:*`, so installing
# from inside `api/` fails with ERR_PNPM_WORKSPACE_PKG_NOT_FOUND — the
# workspace manifest and `libs/` simply aren't there.
#
#   docker build -f api/Dockerfile -t goalxi-api .

##################  BUILD  ##################
FROM node:20-alpine AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@9.12.3 --activate

# Manifests first so a source-only edit doesn't bust the install layer.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# Every workspace member's manifest must be present or `--frozen-lockfile`
# sees a lockfile importer with no matching project.
COPY libs ./libs
COPY api/package.json ./api/package.json
COPY settlement/package.json ./settlement/package.json
COPY simulator/package.json ./simulator/package.json
COPY web/package.json ./web/package.json

RUN pnpm install --frozen-lockfile

# Sources, then build the libs before the service — `@goalxi/database`'s
# package.json points at `dist/index.js`, so the service type-check needs
# the compiled output.
COPY api ./api
RUN pnpm -F @goalxi/logger build \
 && pnpm -F @goalxi/database build \
 && pnpm -F goalxi-api build

# Drop devDependencies from the runtime tree. `--prod` keeps the workspace
# `@goalxi/*` links intact (they are regular dependencies, not fetched).
RUN pnpm install --frozen-lockfile --prod --ignore-scripts

##################  RUNTIME  ##################
FROM node:20-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=build /app/libs ./libs
COPY --from=build /app/api ./api

USER node
WORKDIR /app/api

EXPOSE 3000
# TCP probe — the API has no dedicated /health route yet.
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD nc -z 127.0.0.1 3000 || exit 1

CMD ["node", "dist/main.js"]
