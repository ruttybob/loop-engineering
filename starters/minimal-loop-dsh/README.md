# Minimal Loop Starter — dsh

Clone this into your project root to run a **report-only daily triage loop** (L1 readiness).

## Quick Start

1. Copy files into your repo:

   ```bash
   mkdir -p .agents/skills
   cp -r starters/minimal-loop-dsh/.agents/skills/loop-triage .agents/skills/
   cp -r starters/minimal-loop-dsh/.agents/skills/loop-verifier .agents/skills/
   cp starters/minimal-loop-dsh/STATE.md.example STATE.md
   cp starters/minimal-loop-dsh/LOOP.md .
   ```

2. Customize `STATE.md` project name.

3. Start the loop (dsh Automations — the scheduler is the loop):

   ```bash
   automation create --name "loop-daily-triage" --cron "0 9 * * 1-5" --cwd . \
     --prompt "Run loop-triage. Read STATE.md first. Update High Priority and Watch List. Report-only week one."
   ```

   One-off run from an interactive session: say "Run loop-triage".

4. Read `STATE.md` each morning for 1–2 weeks. Tune the triage skill.

5. When triage quality is good, add `minimal-fix` from `templates/SKILL.md.minimal-fix` and enable small auto-wins — pass the `loop-verifier` checklist to an independent sub-agent (maker/checker split).

## What's Included

| File | Purpose |
|------|---------|
| `STATE.md.example` | State spine template |
| `.agents/skills/loop-triage/SKILL.md` | Triage skill |
| `.agents/skills/loop-verifier/SKILL.md` | Checker checklist for L2+ — run it in an independent sub-agent |
| `LOOP.md` | Loop config doc for your team |

## Next Steps

- [Loop Design Checklist](../../docs/loop-design-checklist.md)
- [Daily Triage pattern](../../patterns/daily-triage.md)
- Run `npx @cobusgreyling/loop-audit .` for readiness score
