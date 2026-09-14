---
name: {{id}}
description: One L2 repo-writer tick of worker {{id}} — implement ONE open item inside worktree/, print the Russian Brief to stdout, update the spine. Invoked by run.sh as the tick directive.
---

# {{id}} — one tick

The contract lives in this home: `worker.yaml` (machine truth) and `spec.md`
(human spec). Read both before anything else; they win over memory.

1. **Pick one item.** Read `STATE.md` (and the source it names — for beads,
   the `bd` CLI against the repo's database) and pick exactly ONE open item:
   the one-open-artifact rule. Skip items marked `QUARANTINED` — a human
   owns them now. If the directive says this is a retry, continue the same
   item the previous verdict failed, not a new one.
2. **Implement in the worktree.** Every edit goes inside `worktree/`
   (branch `looping/{{id}}`, base `{{isolation_base_branch}}`). The main
   tree of the target repo is outside your write zone — never touch it.
   Do not run `git commit` or `git push`: the worktree's git metadata lives
   in the main repo's `.git/`, outside your sandbox (a commit is denied
   mechanically), and run.sh commits your change once the verifier passes
   it. Do not open PRs either: publication is not yours.
3. **Brief — to stdout, in Russian.** The item id, what you changed, why you
   believe it solves the item, and what you deliberately left undone.
4. **Spine.** Update `STATE.md` (last run, item status, watch list) and
   append one JSON entry to `loop-run-log.md` (`run_id`, `duration_s`,
   `item`, `outcome`, `tokens_estimate`); keep `loop-budget.md` counters
   current.

Bounds: write only inside this home (worktree, spine files, briefs).
`verify.commands` in worker.yaml is the objective bar your change will be
judged by — run it yourself before declaring the item done. Budget ceiling
is `budget.dailyCap` in worker.yaml; past it, stop and say so in the Brief.
