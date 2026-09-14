#!/usr/bin/env bash
# run.sh — one L2 tick of worker {{id}}: maker → verifier, up to {{retries}}
# attempts, then escalation (SPEC §2.4). Generated from
# templates/run.sh.l2.tpl by the looping scaffold; user customizations
# belong in post-run.sh (it survives re-scaffolds). Self-sufficient bash:
# no jq, no python — the JSON steps go through node (the launcher already
# requires it).
#
# Mechanics worth knowing before editing:
# - `set -u` + pipefail but NOT -e: a failed attempt must not kill the loop;
#   every launch exit code is captured explicitly.
# - The verdict FILE is the truth, the verifier stdout is not: any
#   pre-existing verdict file is deleted before the verifier runs, the
#   verifier gets a fresh per-attempt nonce it must echo inside the JSON,
#   and run.sh accepts the file only through a structural JSON parse that
#   checks the nonce. A forged, truncated or grep-spoofed file cannot read
#   as "pass".
# - A verifier launch that crashes or leaves no valid verdict is an infra
#   abort, not a failed attempt: no retries are burned, nothing is
#   quarantined (a transient outage is not the item's fault).
# - On pass the worktree change is committed locally — never pushed;
#   publishing is run.sh-only, outside the sandbox, gated on publish:true
#   (Task 17). The commit sha becomes the diff base for the next
#   verification, so each verdict judges exactly one item's delta.
set -uo pipefail

# Session cwd defines the sandbox workspaceRoot (no --workdir flag exists),
# so the tick always runs from the worker home.
cd "$(dirname "$0")"

# cron passes a bare PATH; node/tsx/gh live outside /usr/bin on this machine
# class (harness-facts: cron risk, Task 3).
export PATH="{{path}}"

# Launcher: harness checkout, invoked directly — the dsh shim cd's into the
# checkout and would move the sandbox root away from the worker home (Task 1).
DSH_REPO="${DSH_REPO:-{{dsh_repo}}}"
NODE_BIN="${NODE_BIN:-node}"
LAUNCH() { "$DSH_REPO/node_modules/.bin/tsx" "$DSH_REPO/apps/cli/src/bin.ts" "$@"; }

# Pause short-circuits the tick (trigger history stays intact).
if grep -Eq '^paused:[[:space:]]*true' worker.yaml; then
  printf '[%s] paused: tick skipped\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >> run.log
  exit 0
fi

# Single-flight: two overlapping ticks would interleave on one worktree.
# A lock older than 6h is stale (a crashed tick) and gets taken over.
mkdir -p runs
lock=runs/.lock
if ! mkdir "$lock" 2>/dev/null; then
  if [ -z "$(find "$lock" -maxdepth 0 -mmin +360 2>/dev/null)" ]; then
    printf '[%s] tick skipped: another tick holds the lock\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >> run.log
    exit 0
  fi
  rm -rf "$lock"
  mkdir "$lock"
fi
printf '%s\n' "$$" > "$lock/pid"

mkdir -p briefs runs sessions storages verdicts
ts="$(date -u +%Y%m%dT%H%M%SZ)"
start="$(date +%s)"

# Main-tree baseline: the §2.6 bar diffs the target repo's status before
# and after the tick — a write into the main tree is the §2.9 boundary.
git -C "{{source_repo}}" status --porcelain -uall > "runs/.maintree-before-$ts" 2>>run.log || true

retries={{retries}}
attempt=1
pass=false
escalated=false
infra=""
noop=false
pass_attempt=0
pass_nonce=""
attempts_tsv="runs/.attempts-$ts"
: > "$attempts_tsv"
diff_base="{{isolation_base_branch}}"
if [ -f runs/verified-base ]; then diff_base="$(cat runs/verified-base)"; fi

while [ "$attempt" -le "$retries" ] && [ "$pass" = false ]; do

  # 1. MAKER — fresh session; its sandbox writes only inside the home
  #    (worktree/ + state), the main tree is unreachable (§2.9).
  mrc=0
  cont=""
  if [ "$attempt" -gt 1 ]; then
    cont=" Continue the SAME item: read verdicts/$ts-$((attempt - 1)).json and fix what it names."
  fi
  LAUNCH --profile {{id}} --patch "$PWD/profile.patch.yml" \
    "{{maker_directive_l2}} tick=$ts attempt=$attempt.$cont" \
    2>>run.log | tee "briefs/$ts-$attempt.md" >> run.log || mrc=$?

  # A tick that changed nothing has nothing to verify — the maker may be
  # honestly reporting a budget stop or an empty frontier. Skipping the
  # verifier keeps the verdict meaningful (it judges a delta, not a void)
  # and saves a session. A no-op tick is not a failure.
  last_verified="$(cat runs/verified-base 2>/dev/null || printf '%s' '{{isolation_base_branch}}')"
  last_verified_sha="$(git -C worktree rev-parse --verify -q "$last_verified" 2>/dev/null || printf '')"
  wt_head="$(git -C worktree rev-parse HEAD 2>/dev/null || printf '')"
  if [ -n "$wt_head" ] && [ "$wt_head" = "$last_verified_sha" ] \
    && [ -z "$(git -C worktree status --porcelain 2>/dev/null)" ]; then
    printf '%s\t%s\t%s\t%s\n' "$attempt" "$mrc" "0" "noop" >> "$attempts_tsv"
    printf '[%s] no-op tick: nothing changed since the last verified point — verifier skipped\n' "$ts" >> run.log
    noop=true
    break
  fi

  # 2. VERIFIER — fresh session, its patch on top of the maker patch
  #    (§2.4); stdout+stderr land in the verify log, the verdict file is
  #    written by the verifier via bash inside the sandbox root.
  nonce="$ts-$attempt-$(head -c8 /dev/urandom | od -An -tx1 | tr -d ' \n')"
  vf="verdicts/$ts-$attempt.json"
  rm -f "$vf"
  printf '\n=== verifier attempt %s (tick %s) ===\n' "$attempt" "$ts" >> "runs/$ts.verify.log"
  vrc=0
  LAUNCH --profile {{id}} --patch "$PWD/profile.patch.yml" --patch "$PWD/profile.verify.patch.yml" \
    "{{verifier_directive}} tick=$ts attempt=$attempt nonce=$nonce verdict-file=$vf diff-base=$diff_base" \
    >> "runs/$ts.verify.log" 2>&1 || vrc=$?

  # Structural verdict read: nonce-checked JSON.parse, never a grep.
  verdict=""
  if [ "$vrc" -eq 0 ] && [ -f "$vf" ]; then
    verdict="$("$NODE_BIN" -e '
      const j = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
      if (j.nonce !== process.argv[2]) process.exit(3);
      if (j.verdict !== "pass" && j.verdict !== "fail") process.exit(3);
      console.log(j.verdict);
    ' "$vf" "$nonce" 2>>run.log)" || verdict=""
  fi

  if [ -z "$verdict" ]; then
    infra="attempt $attempt: verifier launch (exit $vrc) or verdict unreadable"
    printf '%s\t%s\t%s\t%s\n' "$attempt" "$mrc" "$vrc" "infra" >> "$attempts_tsv"
    break
  fi

  printf '%s\t%s\t%s\t%s\n' "$attempt" "$mrc" "$vrc" "$verdict" >> "$attempts_tsv"

  if [ "$verdict" = "pass" ]; then
    pass=true
    pass_attempt=$attempt
    pass_nonce=$nonce
    # Keep the verified change as a local commit (no push: publish is
    # run.sh-only, §2.11); the sha becomes the next diff base.
    if git -C worktree add -A >>run.log 2>&1 \
      && git -C worktree commit -q -m "looping({{id}}): verified pass (tick $ts attempt $attempt)" >>run.log 2>&1; then
      git -C worktree rev-parse HEAD > runs/verified-base
    fi
  fi

  attempt=$((attempt + 1))
done

final_rc=0
if [ "$pass" = false ] && [ "$noop" = false ]; then
  final_rc=1
  if [ -z "$infra" ]; then
    # Escalation (§2.4): run-log entry, human-needed Brief, quarantine the
    # item, keep the worktree — it holds the evidence.
    escalated=true
    item="$("$NODE_BIN" -e '
      const j = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
      if (typeof j.item === "string" && j.item) console.log(j.item);
    ' "verdicts/$ts-$((attempt - 1)).json" 2>>run.log || true)"
    printf '{"run_id":"%s","outcome":"needs-human","attempts":%s}\n' "$ts" "$retries" >> loop-run-log.md
    if [ -n "${item:-}" ]; then
      printf '\nQUARANTINED %s — needs human (tick %s, %s attempts failed verification)\n' \
        "$item" "$ts" "$retries" >> STATE.md
    fi
    last=$((attempt - 1))
    if [ "$last" -ge 1 ] && [ -f "briefs/$ts-$last.md" ]; then
      { printf 'НУЖЕН ЧЕЛОВЕК: %s попыток не прошли верификацию (тик %s, айтем — в вердикте).\n' "$retries" "$ts"
        cat "briefs/$ts-$last.md"; } > "briefs/$ts-$last.md.new"
      mv "briefs/$ts-$last.md.new" "briefs/$ts-$last.md"
    fi
  fi
fi

# PUBLISH — outside any agent session, only after a nonce-valid pass and
# only when the worker opted in (§2.11). A refusal fails the tick: the
# change stays committed in the worktree, but the human must see that
# publication did not happen.
publish_note=""
if [ "$pass" = true ] && grep -Eq '^publish:[[:space:]]*true' worker.yaml; then
  if [ -f bin/publish.sh ]; then
    if bash bin/publish.sh "$ts" "$pass_attempt" "$pass_nonce" "briefs/$ts-$pass_attempt.md" >>run.log 2>&1; then
      publish_note="published"
    else
      publish_note="refused (see run.log)"
      final_rc=1
    fi
  else
    publish_note="bin/publish.sh missing (re-scaffold the home)"
    final_rc=1
  fi
fi

# Machine envelope (§2.6): models of both steps, every attempt, escalation,
# publication result.
end="$(date +%s)"
"$NODE_BIN" -e '
  const fs = require("fs");
  const [ts, tsv, start, end, finalRc, escalated, infra, pass, note, noop] = process.argv.slice(1);
  const attempts = fs.readFileSync(tsv, "utf8").trim().split("\n").filter(Boolean).map((line) => {
    const [n, makerExit, verifierExit, verdict] = line.split("\t");
    return { n: Number(n), makerExit: Number(makerExit), verifierExit: Number(verifierExit), verdict };
  });
  fs.unlinkSync(tsv);
  const last = attempts.length ? attempts[attempts.length - 1].n : 0;
  let publish = null;
  if (fs.existsSync("runs/.publish-" + ts)) {
    publish = JSON.parse(fs.readFileSync("runs/.publish-" + ts, "utf8"));
    fs.unlinkSync("runs/.publish-" + ts);
  } else if (note) {
    publish = { error: note };
  }
  fs.writeFileSync("runs/" + ts + ".json", JSON.stringify({
    id: "{{id}}", autonomy: "L2", ts,
    exitCode: Number(finalRc), durationSec: Number(end) - Number(start),
    brief: last ? "briefs/" + ts + "-" + last + ".md" : null,
    models: {
      maker: { provider: "{{maker_provider}}", model: "{{maker_model}}" },
      verifier: { provider: "{{verifier_provider}}", model: "{{verifier_model}}" },
    },
    attempts, escalated: escalated === "true", infraAbort: infra || null, publish,
    noOpTick: noop === "true",
  }, null, 2) + "\n");
' "$ts" "$attempts_tsv" "$start" "$end" "$final_rc" "$escalated" "$infra" "$pass" "$publish_note" "$noop"

rm -rf "$lock"

# User-owned hook; the scaffold never overwrites post-run.sh.
if [ -f post-run.sh ]; then bash post-run.sh >> run.log 2>&1 || true; fi

exit "$final_rc"
