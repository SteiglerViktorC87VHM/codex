#!/usr/bin/env bash
set -eu
test "$PERF_SYNTHETIC" = yes
test "$PG_CONTAINER" = v2-thesis-pg
export TZ=UTC SMTP_HOST=127.0.0.1 CATALOG_CACHE_ENABLED=true CATALOG_LOCAL_CACHE_ENABLED=true
mkdir -p "$OUT"
for i in 1.10 1.6 1.16 2.6 2.16 2.10 3.16 3.10 3.6;do
 export BENCH_POOL=${i#*.} DATABASE_NAME=perf26_race_r${i%.*}p${i#*.}
 test ! -f "$OUT/$i.log"
 docker exec "$PG_CONTAINER" createdb -U postgres "$DATABASE_NAME"
 npm run db:migrate >"$OUT/$i.migration"
 rc=0
 node --env-file=.env test/performance/final/race.cjs > "$OUT/$i.log" 2>&1 || rc=$?
 echo "$i exit $rc"
 grep '"phase":"pay"' "$OUT/$i.log" || exit 1
done
