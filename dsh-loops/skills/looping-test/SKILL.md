---
name: looping-test
description: Stage 5 of the looping pipeline — run one real tick of the scaffolded L1 worker and check it against the §2.6 test bar via verify.mjs. Invoked by the looping-scaffold tail with a home path, or explicitly as /looping-test.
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

One real tick (`bash run.sh`), then five conditions, each with evidence:
exit 0; stdout non-empty (the Brief); every `required` artifact updated;
`loop-run-log.md` updated; no writes outside sink ∪ spine ∪ runs/log.

Done when: the script printed a report for every condition.

## Step 2 — read the report

Green (`verify: GREEN`, exit 0) → the gate is passed; go to the tail.
Red → show the user every failing condition with its evidence verbatim.
Do not retry silently, do not "fix" the worker yourself: a red bar goes
back to the human with the evidence (the fix is a spec or skill change,
then a re-test).

Done when: either the bar is green, or the user has the full red report.

## Next stage

Artifact: the green bar report (tick + 5/5 conditions). Gate: every
condition green — one red is a stop. Gate passed → invoke the
`looping-accept` skill with the home path; it walks the acceptance
checklist and, at the end, the human installs the trigger by hand.
