#!/usr/bin/env bash
# run.sh — one tick of worker {{id}}. Generated from templates/run.sh.tpl by
# the looping scaffold; user customizations belong in post-run.sh (it survives
# re-scaffolds). Self-sufficient: no dependencies on the looping pack.
set -euo pipefail

# Session cwd defines the sandbox workspaceRoot (no --workdir flag exists),
# so the tick always runs from the worker home.
cd "$(dirname "$0")"

# cron passes a bare PATH; node/tsx/gh live outside /usr/bin on this machine class
# (harness-facts: cron risk, Task 3).
export PATH="{{path}}"

# Launcher: harness checkout, invoked directly — the dsh shim cd's into the
# checkout and would move the sandbox root away from the worker home (Task 1).
DSH_REPO="${DSH_REPO:-{{dsh_repo}}}"
LAUNCH() { "$DSH_REPO/node_modules/.bin/tsx" "$DSH_REPO/apps/cli/src/bin.ts" "$@"; }

# Pause short-circuits the tick (trigger history stays intact).
if grep -Eq '^paused:[[:space:]]*true' worker.yaml; then
  printf '[%s] paused: tick skipped\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >> run.log
  exit 0
fi

mkdir -p briefs runs sessions storages
ts="$(date -u +%Y%m%dT%H%M%SZ)"
start="$(date +%s)"

# L1 tick: a single headless call; stdout is the Brief, stderr lands in run.log.
rc=0
LAUNCH --profile {{id}} --patch "$PWD/profile.patch.yml" \
  "{{directive}}" 2>>run.log | tee "briefs/$ts.md" >> run.log || rc=$?

# Machine envelope for looping-ops and future chaining (do not parse run.log).
end="$(date +%s)"
cat > "runs/$ts.json" <<EOF
{
  "id": "{{id}}",
  "autonomy": "{{autonomy}}",
  "ts": "$ts",
  "exitCode": $rc,
  "durationSec": $((end - start)),
  "brief": "briefs/$ts.md",
  "model": { "provider": "{{maker_provider}}", "model": "{{maker_model}}" }
}
EOF

# User-owned hook; the scaffold never overwrites post-run.sh.
if [ -f post-run.sh ]; then bash post-run.sh >> run.log 2>&1 || true; fi

exit $rc
