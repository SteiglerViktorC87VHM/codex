#!/usr/bin/env bash
# Run from Backend. Each trial creates a new database on a local disposable instance.
set -euo pipefail
: "${OUT:?}" "${PG_CONTAINER:?}" "${PERF_SYNTHETIC:?}"
test "$PERF_SYNTHETIC" = yes
test "$PG_CONTAINER" = v2-thesis-pg
export TZ=UTC SMTP_HOST=127.0.0.1 STRIPE_SECRET_KEY=sk_test_local_placeholder PERF_STEADY_CLIENTS=10
export DATABASE_HOST=127.0.0.1 DATABASE_PORT=25432 REDIS_HOST=127.0.0.1 REDIS_PORT=26379
mkdir -p "$OUT"
trial() {
 local name=$1
 case "${name: -1}" in A) export PERF_MODE=off;; B) export PERF_MODE=redis;; C) export PERF_MODE=local;; *) exit 2;; esac
 export DATABASE_NAME=codex_phase27v26_${name,,}_perf RAW="$OUT/$name.csv" PERF_STEADY_SECONDS=$2 SPIKE=$3
 test ! -f "$RAW"
 docker exec "$PG_CONTAINER" createdb -U postgres "$DATABASE_NAME"
 npm run db:migrate >"$OUT/$name.migration"
 echo "$name $(date -u)"
 node --env-file=.env test/performance/final/mixed.cjs >"$OUT/$name.jsonl" 2>"$OUT/$name.log"
 tail -1 "$OUT/$name.jsonl"
 grep -q '"event":"invariants"' "$OUT/$name.jsonl"
}
case "$1" in
  smoke) trial checkA 5 no ;;
  short) for id in r1A r1B r1C r2B r2C r2A r3C r3A r3B;do trial "$id" 25 no;done ;;
  soak) trial soakC "${SECONDS_STABLE:-1800}" yes ;;
  *) exit 2;;
esac
