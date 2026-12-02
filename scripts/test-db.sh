#!/bin/sh
# Start a throwaway Postgres 16 for the integration tests and print the URL to export.
#
#   sh scripts/test-db.sh            # start (or reuse) the container
#   sh scripts/test-db.sh stop       # remove it
#
# Then: AUTHORITY_TEST_DATABASE_URL=postgres://authority:authority@127.0.0.1:55498/authority_test pnpm test
set -eu

NAME="${AUTHORITY_TEST_DB_CONTAINER:-authority-test-pg}"
PORT="${AUTHORITY_TEST_DB_PORT:-55498}"
URL="postgres://authority:authority@127.0.0.1:${PORT}/authority_test"

if [ "${1:-}" = "stop" ]; then
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  echo "removed $NAME"
  exit 0
fi

if ! docker ps --format '{{.Names}}' | grep -qx "$NAME"; then
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  docker run -d --name "$NAME" \
    -e POSTGRES_USER=authority -e POSTGRES_PASSWORD=authority -e POSTGRES_DB=authority_test \
    -p "127.0.0.1:${PORT}:5432" \
    postgres:16 >/dev/null
fi

i=0
until docker exec "$NAME" pg_isready -U authority -d authority_test >/dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -gt 60 ]; then
    echo "Postgres did not become ready" >&2
    exit 1
  fi
  sleep 1
done

echo "export AUTHORITY_TEST_DATABASE_URL=$URL"
