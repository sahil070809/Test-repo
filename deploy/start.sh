#!/bin/sh
set -eu
umask 077
export STORE_DB="${STORE_DB:-/data/store.sqlite}"

if [ -n "${STORE_CATALOG_JSON:-}" ]; then
  STORE_CONFIG=$(mktemp /tmp/goodday-catalog.XXXXXX)
  printf '%s\n' "$STORE_CATALOG_JSON" > "$STORE_CONFIG"
  export STORE_CONFIG
else
  export STORE_CONFIG="${STORE_CONFIG:-/data/catalog.local.json}"
fi

app_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)

if [ "${1:-}" = "init-db" ]; then
  exec node "$app_dir/server.js" --init-db
fi
if [ "$#" -gt 0 ]; then
  printf '%s\n' "Usage: start.sh [init-db]" >&2
  exit 2
fi

if [ "${GOODDAY_INIT_NEW_DB:-0}" = 1 ] && [ ! -e "$STORE_DB" ]; then
  db_dir=$(dirname -- "$STORE_DB")
  if [ "$db_dir" != /data ] || ! awk '$5 == "/data" { mounted = 1 } END { exit !mounted }' /proc/self/mountinfo; then
    printf '%s\n' 'Automatic initialization requires a mounted volume at /data.' >&2
    exit 1
  fi
  node "$app_dir/server.js" --init-db
fi
exec node "$app_dir/server.js"
