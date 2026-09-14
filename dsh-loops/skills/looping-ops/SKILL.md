---
name: looping-ops
description: Standing operations surface of the looping pack — worker status, install, pause, resume, remove via ctl.mjs. Use when the user asks about looping worker state, wants to pause or resume a worker, or retire one. Not a pipeline stage.
---

# looping-ops

You operate existing workers. You never enter the authoring chain from
here — a new worker starts at `looping-router`. All mechanics live in one
script; you run it and read the output to the user.

```
node dsh-loops/scripts/ctl.mjs status [--all] | install <id> | pause <id> | resume <id> | remove <id>
```

## status

`status` scans `cwd/.loops`; `--all` adds `~/loops` and any `roots:` from
`~/loops/config.yaml` (its absence is fine — a missing config just means no
extra roots). Every row states facts, not files: profile presence is
`~/.dsh/profiles/<id>/package.json`; trigger presence is the
`# looping:<id>` marker in `crontab -l` output (cron) or the plist file
(launchd); the last tick comes from the newest `runs/<ts>.json` envelope.

Done when: the user saw the rows (or the honest "no workers" line).

## install

Recreates the profile stub and prints the trigger commands. Nothing is
installed — triggers are the human's hands (§2.3).

Done when: the commands are in front of the user.

## pause / resume

Flips `paused:` in `worker.yaml`. A paused tick still fires (trigger
history intact) but `run.sh` short-circuits: exit 0, a line in `run.log`,
no model call, no envelope.

Done when: the flag is flipped and confirmed by a status read.

## remove

Prints exactly the commands: uninstall the trigger, remove the worktree
(L2), remove the profile, remove the home. Executes nothing — destruction
is the human's hands.

Done when: the command list is in front of the user.

## Bounds

Read-only by default: the only writes are the `paused` flag (pause/resume)
and the profile stub (install). Everything destructive or scheduled is
printed, never run.
