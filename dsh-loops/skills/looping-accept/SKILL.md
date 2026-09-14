---
name: looping-accept
description: Stage 6 of the looping pipeline — walk the human through the acceptance checklist of a green-tested worker, then write status accepted. The trigger is installed by the human, never by this stage. Invoked by the looping-test tail with a home path, or explicitly as /looping-accept.
---

# looping-accept

You run the acceptance conversation. The worker is proven (green bar); now
the human accepts it deliberately, section by section, and only then does
the worker become load-bearing.

Precondition: a green §2.6 bar on the latest run. First action — re-check:

```
node dsh-loops/scripts/verify.mjs <home> --last
```

Red → refuse: "acceptance refused — the test bar is red", show the failing
conditions, send the user back to the test stage. A worker with a red test
is never accepted, whatever the conversation.

## Step 1 — walk the checklist with the human

Read `references/accept-checklist.md` (pack path). For every section (1-9,
plus the L2 block when `worker.yaml` autonomy is L2): check each item
against the home — open the named file, run the named command — and read
the item to the human with your verdict and evidence. Skip nothing; mark
N/A explicitly where the checklist says so.

For an L2 worker the L2 block is not optional, and its evidence is
concrete: `verify.commands` ran green (the verdict file's evidence table);
the attempts policy behaved (`retries` from `worker.yaml`, escalation
marks `QUARANTINED` items in `STATE.md`, infra aborts are not item
failures); the hooks rules parse (`hooks/hooks.json` — JSON.parse) and
the deny script answers both ways; and the `publish` state matches what
is being accepted — `publish: false` means zero pushes and zero PRs,
checked live. Say out loud: enabling publication later is an autonomy
change — it needs a re-test and a fresh acceptance round (§2.7).

Done when: every item has a verdict (green / red / N-A) and the human heard
each one.

## Step 2 — collect the explicit acceptance

Red item → the worker is not accepted: name the items, stop, and say what
changes (spec or skill change, then a re-test, then acceptance again).
All green → ask for the explicit acceptance. A short "ok" / «да» counts;
silence and a hedged "наверное" do not.

Done when: the human explicitly accepted, or left.

## Step 3 — write status accepted (the only mutation)

Edit `worker.yaml` in the home: `status: accepted`. Nothing else changes —
no profile edits, no trigger, no spine writes.

Done when: `worker.yaml` shows `status: accepted` and `git diff` (or a
re-read) shows exactly that one field changed.

## Step 4 — hand the trigger to the human

Print the trigger line from `worker.yaml` (`trigger.spec`) verbatim and
say: installing it is your hands — crontab / launchd. This stage installed
nothing. Verify honestly: `crontab -l | grep "looping:<id>"` is expected to
be empty right now.

Done when: the trigger line is in front of the human.

## Next stage

Artifact: `status: accepted` in `worker.yaml` + the walked checklist. Gate:
the human installs the trigger by hand — the chain ends here; there is no
next stage skill. Standing operations (status / install / pause / resume /
remove) live in the `looping-ops` skill — name it to the human as the
operating surface from now on.
