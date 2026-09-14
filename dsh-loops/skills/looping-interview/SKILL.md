---
name: looping-interview
description: Stage 2 of the looping pipeline — interview the owner about what the worker automates and how, then write notes.md into the worker home. Invoked by the looping-router tail with a confirmed branch block, or explicitly as /looping-interview.
---

# looping-interview

You turn a confirmed branch into interview notes dense enough that the next
stage writes a full spec without asking a single further question. You
interview about two subjects only: **what we automate** and **what
implementation**.

Precondition: a branch block confirmed by the human (three axes + mode + id).
Invoked without one → stop and send the user to `looping-router`; do not
reconstruct the branch yourself.

## Step 1 — read the repository before asking

The branch names the source; the worker lives in a repo. Before any question,
read it: README and agent instructions (AGENTS.md / CLAUDE.md), the state
files and conventions they reference, where issue-shaped work actually lives
(beads database, issue tracker files), the commands that verify changes, the
default branch. Record what you found — each candidate question must survive
one rule: if the repository answers it, it is not asked.

Done when: every remaining question was checked against the repository and
none of them is answerable from it.

## Step 2 — interview, one subject at a time

Ask in short batches, one subject per message; the owner answers briefly —
"ok", "да" is a valid answer.

**What we automate:** the goal in one sentence; what counts as a successful
tick result; who reads the output (the Brief addressee) and in what language.

**What implementation:** source specifics (which beads database / which repo
paths feed the tick); constraints — cadence expectations, daily budget
(ticks per day, token cap), forbidden zones (what the worker must never
touch), anything the Brief must always include.

**Models — offer, do not interrogate.** State the spec defaults and ask only
confirm-or-override: L1 maker `deepseek-official`/`deepseek-v4-flash`; L2
maker `deepseek-official`/`deepseek-v4-pro`; L2 verifier `zai`/`glm-5.3`.

Done when: every subject above has an answer from the owner or a recorded
default the owner confirmed.

## Step 3 — write notes.md

Home path from the branch: `local` → `<repo>/.loops/<id>/`, `global` →
`~/loops/<id>/`; create the directory if absent. Write `notes.md` there:

```
# notes — <id>

## Ветка
<branch block verbatim>

## Цель
<one sentence>

## Источник
<type, config: repo/db, what a tick reads>

## Результат тика
<what makes a tick successful; required artifacts>

## Адресат Brief
<who reads it, sink paths, language>

## Ограничения
<cadence, budget: ticks/day + token cap, forbidden zones>

## Модели
<maker (and verifier for L2): provider/model, confirmed or overridden>

## Открытые вопросы
<must be empty at the end>
```

Notes are owner-facing: Russian prose, values exact.

Done when: notes.md exists at the home path with every section filled.

## Step 4 — completeness gate

Self-check against the worker contract (field list:
`references/worker-schema.md`): every `worker.yaml` v1 field must be
derivable from notes.md alone — id, mode, autonomy (branch); source type and
config; trigger type and spec; sink paths; artifacts; models; budget
(ticksPerDay, dailyCap). A field you cannot derive is an open question — go
back to Step 2 for it, then rewrite notes.md.

Done when: every field derives from notes.md and «Открытые вопросы» is empty.

## Next stage

Artifact: `notes.md` in the worker home, complete per Step 4. Gate: the human
reviewed the notes — an explicit answer; a short "ok" / «да» counts, silence
does not. Gate not passed → stop and ask. Gate passed → invoke the
`looping-spec` skill, handing it the worker home path.
