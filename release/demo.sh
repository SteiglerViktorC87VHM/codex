#!/usr/bin/env bash
# No free-form API address, database or credentials. Only the local disposable lab.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
D=${LAB_PATH:?}
[[ $D == /* && -f "$D/id" && -f "$D/cert.pem" && -f "$D/backend.env" ]]
id=$(cat "$D/id")
[[ $id =~ ^qa[0-9a-f]{10}$ ]]
test "$(docker port "$id-pg" 5432/tcp)" = 127.0.0.1:19432
test "$(docker port "$id-redis" 6379/tcp)" = 127.0.0.1:19479
test "$(docker port "$id-mail" 1025/tcp)" = 127.0.0.1:19425
test "$(docker exec "$id-pg" psql -U qa -d qa_release -Atc 'SELECT count(*) FROM migrations')" = 15
export NODE_EXTRA_CA_CERTS="$D/cert.pem"
node smoke.cjs local "$D" "${1:?output directory required}" 127.0.0.1
