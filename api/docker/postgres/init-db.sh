#!/bin/sh
set -e

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
    -- `goalxi` is the only database name this project uses. The backend
    -- (api/.env.docker, api/.env) and the init script must agree on it.
    SELECT 'CREATE DATABASE goalxi'
    WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'goalxi')\gexec
EOSQL

echo "Database initialization completed!"
