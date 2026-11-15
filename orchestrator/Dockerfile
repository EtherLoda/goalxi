# syntax=docker/dockerfile:1
#
# GoalXI orchestrator worker image — the ONLY process allowed to run the
# settlement `@Cron` handlers. Never scale this service to more than one
# replica: the multi-step writes (season transition, promotion/relegation,
# standings init) are not covered by a distributed lock.
#
# Build context is the REPOSITORY ROOT (see api/Dockerfile for why):
#   docker build -f orchestrator/Dockerfile -t goalxi-orchestrator .

##################  BUILD  ##################
FROM node:20-alpine AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@9.12.3 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# Every workspace member's manifest must be present or `--frozen-lockfile`
# sees a lockfile importer with no matching project.
COPY libs ./libs
COPY api/package.json ./api/package.json
COPY orchestrator/package.json ./orchestrator/package.json
COPY engine/package.json ./engine/package.json
COPY web/package.json ./web/package.json

RUN pnpm install --frozen-lockfile

COPY settlement ./settlement
RUN pnpm -F @goalxi/logger build \
 && pnpm -F @goalxi/database build \
 && pnpm -F orchestrator build

RUN pnpm install --frozen-lockfile --prod --ignore-scripts

##################  RUNTIME  ##################
FROM node:20-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=build /app/libs ./libs
COPY --from=build /app/settlement ./settlement

RUN mkdir -p /app/logs/settlement && chown -R node:node /app/logs
USER node
WORKDIR /app/settlement
VOLUME ["/app/logs/settlement"]

CMD ["node", "dist/main.js"]
