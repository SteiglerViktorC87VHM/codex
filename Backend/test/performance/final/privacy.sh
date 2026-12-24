#!/usr/bin/env bash
set -euo pipefail
export DATABASE_NAME=perf26_privacy
: "${PG_CONTAINER:=v2-thesis-pg}"
[[ "$PG_CONTAINER" = v2-thesis-pg ]]
docker exec "$PG_CONTAINER" createdb -U postgres "$DATABASE_NAME"
npm run db:migrate
sql(){ docker exec -i "$PG_CONTAINER" psql -v ON_ERROR_STOP=1 -At -U postgres -d "$DATABASE_NAME"; }
sql <<'SQL'
INSERT INTO audit_logs ("entityType",action,metadata) VALUES
 ('order','DELETED','{"deletedSnapshot":{"phone":"private","city":"private","total":10}}'),
 ('INSTALLED_PLUGIN','UPDATE','{"config":{"token":"private"}}'),
 ('product','EDIT','{"rows":[{"api_key":"private"}]}');
SQL
npm run db:redact-audits
if npm run db:redact-audits -- --apply "$DATABASE_NAME" 2 0; then exit 1; fi
test "$(echo "SELECT count(*) FROM audit_logs WHERE metadata::text LIKE '%private%';"|sql)" = 3
npm run db:redact-audits -- --apply "$DATABASE_NAME" 3 0
test "$(echo "SELECT count(*) FROM audit_logs WHERE metadata::text LIKE '%private%';"|sql)" = 0
test "$(echo "SELECT metadata->'deletedSnapshot'->>'total' FROM audit_logs WHERE action='DELETED';"|sql)" = 10
npm run db:redact-audits
echo "PASS incorrect count rolled back, 3/3 redacted, total retained, no real data"
