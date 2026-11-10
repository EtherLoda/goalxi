# Docker setup (dev infrastructure)

The compose file in `api/` provides the backing services for local
development: PostgreSQL, Redis, pgAdmin, Maildev and the log pipeline
(vector -> Loki, viewed in Grafana). The Nest services can run either in containers or
on the host (`pnpm dev`); both connect to these containers.

## Images

| Service | Image |
| --- | --- |
| db | `postgres:18.6-alpine` |
| redis | `redis:8.8.4-alpine` |
| vector | `timberio/vector:0.61.0-alpine` |
| loki | `grafana/loki:3.6.2` |
| grafana | `grafana/grafana:13.2.5` |

Versions are pinned to match `docker-compose.prod.yml` so dev and prod
behave the same. Bump both files together.

> **Postgres 18 note** - `PGDATA` now lives under
> `/var/lib/postgresql/18/docker`, so the named volume is mounted on
> `/var/lib/postgresql`. Mounting `.../data` (the 16.x convention) makes the
> container refuse to start.

## Database initialization

`docker/postgres/init-db.sh` is mounted into `/docker-entrypoint-initdb.d/`
and runs **once**, on the first start of an empty data volume. It creates the
`goalxi` database.

| Setting | Value |
| --- | --- |
| Database | `goalxi` |
| User | `postgres` |
| Password | `postgres` |

Both the host-side `.env` (`api/.env`) and the compose stack
(`api/.env.docker`) point at `goalxi` - there is no second database name.

## Everyday commands

```bash
# start the infrastructure
docker compose -f api/docker-compose.yml up -d db redis

# with the log pipeline (vector -> loki -> grafana)
docker compose -f api/docker-compose.yml up -d vector loki grafana

# migrations + a fresh world (small pyramid: 2 leagues / 32 teams)
cd api && pnpm migration:up
cd ../settlement && pnpm init:run --init-date=2026-11-09 --small --force

# logs
docker compose -f api/docker-compose.yml logs -f db
docker compose -f api/docker-compose.yml logs -f redis

# psql
docker exec -it goalxi-db psql -U postgres -d goalxi
```

## Clean restart (deletes all data)

```bash
docker compose -f api/docker-compose.yml down -v
docker compose -f api/docker-compose.yml up -d db redis
cd api && pnpm migration:up
cd ../settlement && pnpm init:run --init-date=<YYYY-MM-DD> --small --force
```

`init:run` truncates every game table and rebuilds leagues, teams, squads,
the 480-match schedule, weather, announcements and scout candidates. User
accounts are wiped with it - they have to be registered again.

## Services and ports

| Container | Port(s) |
| --- | --- |
| `goalxi-db` | 25432 -> 5432 |
| `goalxi-redis` | 6379 (password `redispass`) |
| `goalxi-pgadmin` | 18080 |
| `maildev` | 1080 (UI), 1025 (SMTP) |
| `goalxi-vector` | - |
| `goalxi-grafana` | 3001 (UI, `admin` / `GRAFANA_ADMIN_PASSWORD`, default `goalxi-admin`) |
| `goalxi-loki` | 3100 (query API, loopback only) |
