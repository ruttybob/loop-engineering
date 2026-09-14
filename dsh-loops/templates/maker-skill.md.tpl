---
name: {{id}}
description: One L1 report-only tick of worker {{id}} — read the source, print the Russian Brief to stdout, update the spine. Invoked by run.sh as the tick directive.
---

# {{id}} — one tick

The contract lives in this home: `worker.yaml` (machine truth) and `spec.md`
(human spec). Read both before anything else; they win over memory.

1. **Source.** `{{source_type}}` at `{{source_repo}}`.
   For beads: use the `bd` CLI with the repo's database — items ready to
   work now, and items closed or changed since the previous tick (the last
   run id is in `loop-run-log.md`).
2. **Brief — to stdout, in Russian.** Ready items (id, title, one-line
   essence) + a summary of what was done since the previous tick. A tick
   with nothing new still prints the Brief: «пусто» for the list, the
   summary, and the date — proof the tick is alive.
3. **Spine.** Update `STATE.md` (last run, watch list) and append one JSON
   entry to `loop-run-log.md` (`run_id`, `duration_s`, `items_found`,
   `outcome`, `tokens_estimate`); keep `loop-budget.md` counters current.

Bounds: report-only. Write only inside this home (`briefs/` is captured by
run.sh; spine files). Never modify `{{source_repo}}` or anything outside
the home. Budget ceiling is in `worker.yaml` (`budget.dailyCap`) — when the
counter crosses it, print the Brief with an over-budget note and stop.
