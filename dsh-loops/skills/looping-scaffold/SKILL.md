---
name: looping-scaffold
description: Stage 4 of the looping pipeline — render the worker from its home via scaffold.mjs (composition patch, run.sh, maker skill, spine, profile stub; for L2 also the worktree inside the home) and verify the composition with --dump-config. Invoked by the looping-spec tail with a home path, or explicitly as /looping-scaffold.
---

# looping-scaffold

You turn a speced home into a runnable worker. Everything mechanical is
done by the scaffold script; you run it, then prove the composition loads.

Precondition: the home holds `worker.yaml` (status draft) + `spec.md`
reviewed by the human. Invoked without them → stop and send the user to the
spec stage.

## Step 1 — refuse before rendering

The script itself refuses (L3 autonomy; an L2 home without `verify.commands`
or without `isolation {mode: worktree, baseBranch}` — it names what is
missing; a stale worktree directory; status accepted — a production worker
changes through its spec, not a re-scaffold). Read the refusal to the user
verbatim; never work around it.

## Step 2 — run the scaffold

```
node dsh-loops/scripts/scaffold.mjs <home>
```

It renders `profile.patch.yml` (+ the pi-ai provider row when the maker
rides a pi-ai route — settings are sealed, so the composition owns the
route set), `run.sh`, the maker skill, the spine, creates the profile stub
and prints the trigger lines. For L2 it also creates the worktree inside
the home (branch `looping/<id>` at `isolation.baseBranch`) before any
render; renders `profile.verify.patch.yml` (the verifier's delta patch),
the verifier skill (`skills/<id>-verifier/`), the L2 maker skill and the
L2 `run.sh` (maker → verifier, up to `retries` attempts, nonce-checked
verdict files, escalation). It also renders `hooks/hooks.json` +
`hooks/deny-push.js` and inserts the `hooks-claude-code` row into the maker
patch — the mechanical push ban (§2.11); the verifier inherits it, since
its call carries both patches. It renders `bin/publish.sh` — the
orchestrator-only publication path run.sh takes after a green verdict
(§2.11). It warns when maker and verifier ride the same provider family
(§2.10). A re-run leaves a registered worktree untouched and never resets
its branch. It installs nothing and never touches `post-run.sh`.

Done when: the script exits 0 and every rendered file is listed.

## Step 3 — prove the composition

Direct invocation, not the shim (the shim cd's into the checkout and moves
the sandbox away from the home):

```
<worker.yaml dshRepo>/node_modules/.bin/tsx <dshRepo>/apps/cli/src/bin.ts \
  --profile <id> --patch <home>/profile.patch.yml --dump-config
```

Check the dump shows our literal values: tools `native`, approval `never`,
sandbox `workspace-write` with the home as root, skills root = home/skills,
sessions/storages roots inside the home, `agent-default-model` = the pair
from `worker.yaml`, and — for a pi-ai maker — the provider route present.

For an L2 home, dump the verifier half too — both patches, in order:

```
... --profile <id> --patch <home>/profile.patch.yml \
  --patch <home>/profile.verify.patch.yml --dump-config
```

Check the delta took: `agent-default-model` = the verifier pair (a
different family than the maker's), the pi-ai route present for a pi-ai
verifier, and the `tool-fs` row disabled. A silently skipped row leaves the
verifier with full file tooling — that is a stop, not a note.

Done when: exit 0 and every literal above is found in the dump.

## Step 4 — hand the trigger lines to the human

Show the printed trigger line (cron with the `# looping:<id>` marker, or the
launchd label) and say plainly: installing and removing the trigger is the
human's hands, the scaffold installed nothing.

Done when: the trigger lines are shown.

## Next stage

Artifact: the scaffolded home (patch + run.sh + skill + spine + profile
stub). Gate: the composition dump shows every literal value (Step 3) —
a mismatch is a stop, not a note. Gate passed → invoke the `looping-test`
skill with the home path; it runs one tick and checks the §2.6 bar.
