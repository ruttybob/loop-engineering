#!/usr/bin/env bash
# bin/publish.sh — publication for worker {{id}} (SPEC §2.11). Called by
# run.sh AFTER a nonce-valid pass verdict, OUTSIDE any agent session:
# agents cannot push (hooks deny it) and cannot commit (git metadata lives
# in the main repo's .git/, outside the sandbox) — publication is the
# orchestrator's job alone. Never merges; the human merges the PR.
#
# Usage: bin/publish.sh <ts> <pass-attempt> <nonce> <brief-file>
# Refuses: publish not enabled, missing/non-pass/wrong-nonce verdict, any
#   force flag, uncommitted worktree changes, nothing new on the branch,
#   any attempt to touch the base branch. One open PR per worker (AYCE):
#   an existing PR is appended to, a second one is never opened.
set -uo pipefail
cd "$(dirname "$0")/.."

NODE_BIN="${NODE_BIN:-node}"
GH_BIN="${GH_BIN:-gh}"

die() { printf 'publish({{id}}): %s\n' "$1" >&2; exit 1; }

ts="${1:-}"; pat="${2:-}"; nonce="${3:-}"; brief="${4:-}"
[ -n "$ts" ] && [ -n "$pat" ] && [ -n "$nonce" ] && [ -n "$brief" ] \
  || die "usage: publish.sh <ts> <pass-attempt> <nonce> <brief-file>"
for a in "$@"; do
  case "$a" in
    --force|--force-with-lease|-f) die "force push is forbidden (SPEC §2.11)" ;;
  esac
done
[ "$#" -le 4 ] || die "unexpected extra arguments"

grep -Eq '^publish:[[:space:]]*true' worker.yaml || die "publish is not enabled in worker.yaml"

branch="looping/{{id}}"
base="{{isolation_base_branch}}"
[ "$branch" != "$base" ] || die "refusing to publish into the base branch"

vf="verdicts/$ts-$pat.json"
[ -f "$vf" ] || die "no verdict file $vf — nothing green to publish"

item="$("$NODE_BIN" -e '
  const j = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
  if (j.nonce !== process.argv[2]) process.exit(3);
  if (j.verdict !== "pass") process.exit(4);
  if (typeof j.item !== "string" || !j.item) process.exit(5);
  console.log(j.item);
' "$vf" "$nonce")" || die "verdict $vf is not a nonce-valid pass"

git -C worktree diff --quiet || die "worktree has uncommitted changes — the tick must commit first"
git -C worktree fetch -q origin || die "cannot fetch origin"
if git -C worktree rev-parse -q --verify "origin/$branch" >/dev/null \
  && [ "$(git -C worktree rev-parse HEAD)" = "$(git -C worktree rev-parse "origin/$branch")" ]; then
  die "nothing to publish: HEAD is already on origin/$branch"
fi

git -C worktree push -q origin "$branch" || die "git push failed (never forced)"

# AYCE: exactly one open PR per worker — append to it, never open a second.
pr_num="$(cd worktree && "$GH_BIN" pr list --head "$branch" --state open --json number 2>>../../run.log \
  | "$NODE_BIN" -e 'const a = JSON.parse(require("fs").readFileSync(0, "utf8")); console.log((a[0] && a[0].number) || "");')" \
  || die "gh pr list failed — cannot prove there is no open PR, refusing to create one"
created=false
if [ -z "$pr_num" ]; then
  title="looping/{{id}}: $item (tick $ts)"
  body="Item: $item
Brief: $brief
Tick: $ts (verifier pass, attempt $pat)

$(head -c 2000 "$brief" 2>/dev/null || true)

Published by the looping orchestrator; merging is a human decision."
  url="$(cd worktree && "$GH_BIN" pr create --title "$title" --body "$body" --base "$base")" \
    || die "gh pr create failed"
  pr_num="${url##*/}"
  created=true
fi

"$NODE_BIN" -e '
  const fs = require("fs");
  const [out, branch, pr, created, item, ts, brief] = process.argv.slice(1);
  fs.writeFileSync(out, JSON.stringify({
    branch, pr: Number(pr), created: created === "true", item, ts, brief,
  }, null, 2) + "\n");
' "runs/.publish-$ts" "$branch" "$pr_num" "$created" "$item" "$ts" "$brief"

printf 'publish({{id}}): %s PR #%s (%s, item %s, tick %s)\n' \
  "$([ "$created" = true ] && echo created || echo updated)" "$pr_num" "$branch" "$item" "$ts"
