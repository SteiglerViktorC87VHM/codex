#!/usr/bin/env bash
# From Frontend/modular-ecommerce with the local API and production build already running
set -euo pipefail
: "${OUT:?}" "${PLAYWRIGHT_PACKAGE:?}"
mkdir -p "$OUT"
export SMOKE_SYNTHETIC_DB=yes SMOKE_API_URL=http://localhost:3908 SMOKE_WEB_URL=http://localhost:3909 CHROMIUM_PATH=/usr/bin/chromium
export SMOKE_BUILDER_CONTINUOUS=yes SMOKE_BUILDER_FIXED_SIZE=yes SMOKE_BUILDER_INTERACTIONS=yes SMOKE_BUILDER_RENDER_PROFILE=yes SMOKE_BUILDER_ROUNDS=3 SMOKE_EXPECT_DRAFT=yes SMOKE_EXPECT_TIMER_CLEANUP=yes
python "$(dirname "$0")/browser.py" > "$OUT/probe.cjs"
node --check "$OUT/probe.cjs"
git rev-parse HEAD > "$OUT/revision.txt"
for label in "${@:-50}";do
  export SMOKE_BUILDER_SIZE=$label SMOKE_BUILDER_IMAGE_UPLOAD=no
  if [[ $label = png ]];then export SMOKE_BUILDER_SIZE=50 SMOKE_BUILDER_IMAGE_UPLOAD=yes;fi
  test "$(cat /sys/fs/cgroup/memory.current)" -lt 6500000000
  echo "$label $(date -u)"
  timeout 240 node "$OUT/probe.cjs" >"$OUT/$label.jsonl" 2>"$OUT/$label.log"
done
