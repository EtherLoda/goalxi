# syntax=docker/dockerfile:1
#
# GoalXI match simulator image — pure CPU worker on the `match-simulation`
# queue. Scale horizontally by raising `@Processor('match-simulation', {
# concurrency })` first, then by adding replicas.
#
# Build context is the REPOSITORY ROOT:
#   docker build -f simulator/Dockerfile -t goalxi-simulator .

##################  BUILD  ##################
FROM node:20-alpine AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@9.12.3 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# Every workspace member's manifest must be present or `--frozen-lockfile`
# sees a lockfile importer with no matching project.
COPY libs ./libs
COPY api/package.json ./api/package.json
COPY settlement/package.json ./settlement/package.json
COPY simulator/package.json ./simulator/package.json
COPY web/package.json ./web/package.json

RUN pnpm install --frozen-lockfile

COPY simulator ./simulator
RUN pnpm -F @goalxi/logger build \
 && pnpm -F @goalxi/database build \
 && pnpm -F simulator build

RUN pnpm install --frozen-lockfile --prod --ignore-scripts

##################  RUNTIME  ##################
FROM node:20-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=build /app/libs ./libs
COPY --from=build /app/simulator ./simulator

RUN mkdir -p /app/logs/simulator && chown -R node:node /app/logs
USER node
WORKDIR /app/simulator
VOLUME ["/app/logs/simulator"]

CMD ["node", "dist/main.js"]
