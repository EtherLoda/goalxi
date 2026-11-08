# syntax=docker/dockerfile:1
#
# GoalXI web image (Next.js standalone output).
#
# Build context is the REPOSITORY ROOT because `web` is a workspace member
# and the root lockfile is the single source of truth:
#   docker build -f web/Dockerfile \
#     --build-arg NEXT_PUBLIC_API_URL=https://goalxi.app/api/v1 \
#     -t goalxi-web .
#
# `next.config.ts` sets `output: "standalone"`, so the runtime image only
# carries the traced server bundle instead of the whole `node_modules`
# (roughly 200 MB vs ~1.5 GB).

##################  BUILD  ##################
FROM node:20-alpine AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@9.12.3 --activate

# `NEXT_PUBLIC_*` is inlined at build time, not read at runtime.
ARG NEXT_PUBLIC_API_URL=http://localhost:3000/api/v1
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# Every workspace member's manifest must be present or `--frozen-lockfile`
# sees a lockfile importer with no matching project.
COPY libs ./libs
COPY api/package.json ./api/package.json
COPY settlement/package.json ./settlement/package.json
COPY simulator/package.json ./simulator/package.json
COPY web/package.json ./web/package.json
RUN pnpm install --frozen-lockfile --filter web...

COPY web ./web
RUN pnpm -F web build

##################  RUNTIME  ##################
FROM node:20-alpine AS runtime
ENV NODE_ENV=production
ENV PORT=8000
WORKDIR /app

# Standalone in a monorepo emits `.next/standalone/web/server.js` plus the
# hoisted node_modules it actually uses.
COPY --from=build /app/web/.next/standalone ./
COPY --from=build /app/web/.next/static ./web/.next/static
COPY --from=build /app/web/public ./web/public

USER node
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD nc -z 127.0.0.1 8000 || exit 1

CMD ["node", "web/server.js"]
