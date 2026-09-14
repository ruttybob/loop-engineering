---
name: looping-test
description: Stage 5 of the looping pipeline — run one real tick of the scaffolded worker (L1 or L2) and check it against the §2.6 test bar via verify.mjs. Invoked by the looping-scaffold tail with a home path, or explicitly as /looping-test.
---

# looping-test

You prove the worker earns its keep: one real tick, then the bar. The
mechanics live in the verify script; you run it and read the report
honestly — a red condition is a stop, never a note.

Precondition: a scaffolded home (`run.sh`, `profile.patch.yml`, the maker
skill). Invoked without them → stop and send the user to the scaffold stage.

## Step 1 — run the tick and the bar

```
node dsh-loops/scripts/verify.mjs <home>
```

One real tick (`bash run.sh`), then the base conditions, each with evidence:
exit 0; stdout non-empty (the Brief); every `required` artifact updated;
`loop-run-log.md` updated; no writes outside sink ∪ spine ∪ runs/log.

For an L2 home the bar adds four more (§2.6): verifier verdict `pass`
(a no-op tick — budget stop / empty frontier — says so explicitly and
carries nothing to verify); `verify.commands` all exit 0 per the verdict
file's evidence table; the main tree of the target repo unchanged
(`git status` before/after the tick); the publish gate — `publish: false`
means the branch is absent on origin and there are zero open PRs,
`publish: true` means the branch is pushed and there is exactly one open
PR. `gh` unavailable is RED, not a skip.

Done when: the script printed a report for every condition.

## Step 2 — read the report

Green (`verify: GREEN`, exit 0) → the gate is passed; go to the tail.
Red → show the user every failing condition with its evidence verbatim.
Do not retry silently, do not "fix" the worker yourself: a red bar goes
back to the human with the evidence (the fix is a spec or skill change,
then a re-test). For L2 also show the attempts trail from the envelope
(verdicts per attempt, escalation, infra aborts) — retries and escalation
behavior are part of what the human is accepting.

Done when: either the bar is green, or the user has the full red report.

## Next stage

Artifact: the green bar report (tick + all conditions green, 5 for L1, 9
for L2). Gate: every condition green — one red is a stop. Gate passed →
invoke the `looping-accept` skill with the home path; it walks the
acceptance checklist and, at the end, the human installs the trigger by
hand.
