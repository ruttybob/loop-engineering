# profile.patch.yml — worker session composition (maker).
# Rendered from templates/profile.patch.yml.tpl by the looping scaffold.
#
# Replace semantics: each row below replaces the config of the base row WHOLESALE,
# so every behavior-bearing key of an overridden row is restated here (SPEC §2.5;
# full key sets — references/harness-facts.md, Task 2). Two deliberate exceptions:
#   - skill-filesystem machine-resolved keys (dshHome, agentsHome, bundledSkillDir,
#     watch*) are NOT restated: their schema defaults equal base behavior, and
#     restating machine paths would break portability (the !!js idioms below keep
#     the patch machine-independent).
#   - permission.presets replaces the base three-preset table entirely: the worker
#     lives in exactly one preset, so the base presets are intentionally dropped.
# L2 renders additionally add the verifier patch, the hooks row and provider rows
# (Task 15-16); this L1 template carries none of them.
- id: tools
  config:
    mode: native
    maxParallelSubCalls: 10

- id: approval
  config:
    policy: never

- id: sandbox-policy
  config:
    mode: workspace-write
    workspaceRoot: !!js process.cwd()

- id: permission
  config:
    presets:
      looping:
        sandbox: workspace-write
        approval: never
        name: looping
        description: 'Worker: write inside its home only; every ask auto-rejected.'
    defaultPreset: looping

- id: skill-filesystem
  config:
    providerName: filesystem
    includeDefaultRoots: false
    customSkillDirs:
      - !!js process.cwd() + '/skills'

- id: session-persistence-jsonl
  config:
    root: !!js process.cwd() + '/sessions'
    compression: zstd

- id: storage-json
  config:
    root: !!js process.cwd() + '/storages'

# Seal the user settings layer: without this, settings.yaml overrides the
# composition and the model pin below is silently ignored (probe #12).
- id: settings
  disabled: true

# The only model selector that exists (no CLI flag, no env). Pair comes from
# worker.yaml models.maker.
- id: agent-default-model
  config:
    provider: {{maker_provider}}
    model: {{maker_model}}

# The worker is not an orchestrator: kill subagent/workflow/goal/ralph/web
# tooling (probe #5 — exact row ids from the base patch).
- id: tool-subagent-control
  disabled: true
- id: tool-subagent-list-agents
  disabled: true
- id: tool-subagent
  disabled: true
- id: tool-subagent-fork
  disabled: true
- id: tool-workflow
  disabled: true
- id: tool-goal
  disabled: true
- id: tool-ralph
  disabled: true
- id: tool-web
  disabled: true

# Owner decision 2026-09-14: plan mode is interactive and useless headless, so the
# exit_plan_mode tool goes away; the job_* tools (row tool-jobs) stay.
- id: plan-mode
  disabled: true
