---
name: looping-spec
description: Stage 3 of the looping pipeline — turn confirmed notes.md into spec.md, worker.yaml and the worker home (id availability check, L2 hard refusals, template render). Invoked by the looping-interview tail with a home path, or explicitly as /looping-spec.
---

# looping-spec

You materialize the worker: from reviewed `notes.md` you produce `spec.md`,
`worker.yaml` and the home skeleton. You write files; you never scaffold the
profile or the composition (next stage does).

Precondition: `notes.md` in the worker home, reviewed by the human. Invoked
without it → stop and send the user to `looping-interview`.

## Step 1 — refuse before writing

Three checks, each a hard stop with the reason named:

1. **id taken:** `~/.dsh/profiles/<id>/` exists → refuse, naming the
   conflicting profile. The id is the profile name; no renames behind the
   owner's back — offer to go back to the branch.
2. **home already materialized:** `worker.yaml` already in the home → refuse;
   one home is materialized once. Changes to an existing worker go through
   its spec and a re-test, not a re-spec.
3. **L2 without an objective signal:** autonomy `L2` and notes lack
   `verify.commands` or `isolation` (`mode: worktree` + base branch) → refuse
   naming what is missing (an L2 repo-writer without an objective gate is not
   generated, §2.9–§2.10).

Done when: none of the three fired, or the user left.

## Step 2 — create the home and render

Home path from the branch: `local` → `<repo>/.loops/<id>/`, `global` →
`~/loops/<id>/`. From the pack (`templates/`):

- `worker.yaml` ← `templates/worker.yaml.tpl` — every field from notes.md;
  `status: draft`, `paused: false`, `createdAt` = now (ISO 8601); `dshRepo` =
  the harness checkout path (machine linkage; env `DSH_REPO` overrides at
  tick runtime). L1 gets no L2 fields.
- `.gitignore` ← `templates/gitignore.tpl` — verbatim.

Render is plain substitution: after it, no `{{` remains in any file.

Done when: both files exist in the home and neither contains `{{`.

## Step 3 — write spec.md

`spec.md` in the home, Russian, owner-facing, derived from notes.md only:
цель; источник (тип, конфиг, что читает тик); результат тика (критерий
успеха, артефакты); адресат Brief (sink, язык); ограничения (cadence,
бюджет, запреты); модели; триггер — для cron строка с маркером
`# looping:<id>`, для launchd ежедневное время `HH:MM` (label
`com.looping.<id>`; пропущенное при выключенной машине навёрстывается при
пробуждении — ставит человек). No new decisions: if a
value is not in notes.md, stop and send the user back to the interview.

Done when: spec.md states every section above.

## Step 4 — validate the worker.yaml

Parse `worker.yaml` as YAML (the loop-engineering repo has `yaml` in its root
devDependencies) and check against the contract
(`references/worker-schema.md`): every required common field present with the
right type; `id` matches `^[a-z][a-z0-9-]*$`; enums valid (`mode`,
`autonomy`, `source.type`, `trigger.type`, `sink.type`, `status`); L1 carries
no L2-only fields.

Done when: the parse succeeds and every check passes.

## Next stage

Artifact: the home with `spec.md` + `worker.yaml` + `.gitignore`. Gate: the
human read spec.md — an explicit answer; a short "ok" / «да» counts, silence
does not. Gate not passed → stop and ask. Gate passed → invoke the
`looping-scaffold` skill with the home path.
