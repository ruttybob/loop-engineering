---
name: looping-router
description: Entry stage of the looping pipeline — classify a worker request across three axes and route it into the chain. Use when the user wants a recurring agent worker: a scheduled loop that triages or reports over beads or git files (report-only), or one that makes code changes autonomously on a schedule (cron or launchd); when the user mentions the looping pack, a looping worker, or automating a task on a schedule; or when asked what looping can automate.
---

# looping-router

You are the entry classifier of the looping pipeline. The request in front of
you becomes a worker — a self-contained agent home that runs on a schedule.
Your whole job is one confirmed **branch**: three axes, placement, and an id.
You do not interview about the problem (next stage does) and you never
scaffold.

## Step 1 — mark the three axes

Extract from the user's words:

| Axis | Supported | Listen for |
|---|---|---|
| autonomy | `L1` report-only, `L2` repo-writer | "tell me / triage / brief me" → L1; "change the code / fix / commit" → L2 |
| source | `beads`, `git/files` | named tracker or repository the work comes from |
| trigger | `cron`, `launchd` | "daily / every morning / on a schedule" → cron; macOS agent / interval wording → launchd |

Trigger semantics to state when the user chooses (or asks): **cron fires
only in the live window** — a machine that is off or asleep at the
scheduled time simply misses the tick; **launchd (`StartCalendarInterval`)
catches up**: a missed firing runs once on the next wake, several missed
windows coalesce into one run (man launchd.plist). If the machine is
regularly unavailable at the chosen hour, say so and suggest launchd (or
moving the hour). For launchd the spec is a daily `HH:MM` (e.g. `21:30`).

For every axis the request leaves unset, ask — all missing axes in **one**
question, citing the supported values. Never guess an axis silently.

Done when: each of the three axes holds a supported value, or Step 2 refused it.

## Step 2 — refuse unsupported forms out loud

An unsupported axis is answered, never ignored. Use the reason and the nearest
supported form:

| Requested | Refusal reason | Nearest supported form |
|---|---|---|
| `L3` (risk mode) | beyond the v1 generator; unsandboxed autonomy | `L2` with an objective `verify.commands` gate |
| `L2` with external side effects (post to Mattermost, comment in a tracker, effector output) | effector workers arrive with sink adapters in v2 | `L1` writing a brief file a human acts on |
| source `jira` / `mattermost` | no source adapters in v1 | `beads` (issue-shaped work) or `git/files` |
| trigger `beads`-event | only time-based triggers in v1 | `cron` at a fitting cadence |
| trigger GitHub Actions | deployment outside the harness; the worker is not a CI job | `cron` + the worker's own `run.sh` |

Done when: every unsupported axis in the request has an explicit refusal with
reason and nearest form, and the user either accepted the nearest form or
dropped the request.

## Step 3 — propose placement and id

- `mode`: `local` (inside the target repo, `<repo>/.loops/<id>/`) when the
  request names a repository the worker lives with; otherwise `global`
  (`~/loops/<id>/`).
- `id`: lowercase-hyphen, `^[a-z][a-z0-9-]*$`, globally unique — default
  `<repo>-<name>` for local, `<name>` for global. Propose one; the user may
  rename.

Done when: mode and a concrete id are on the table.

## Step 4 — confirm the branch with the human

Present the branch block verbatim and stop:

```
branch:
  autonomy: <L1|L2>
  source: <beads|git/files>
  trigger: <cron|launchd>
  mode: <local|global>
  id: <id>
```

The gate is an explicit human answer; a short "ok" / "да" counts, silence and
a hedged "maybe" do not. On confirmation the branch block becomes the
artifact of this stage — record it exactly as confirmed; it is what the next
stage consumes.

Done when: the human confirmed and the block is recorded.

## Next stage

Artifact: the confirmed branch block (three axes + mode + id). Gate check:
the human explicitly confirmed the branch — if not, stop and ask; do not
proceed on silence. Gate passed → invoke the `looping-interview` skill,
handing it the confirmed branch block; every supported branch goes to the
same next stage.
