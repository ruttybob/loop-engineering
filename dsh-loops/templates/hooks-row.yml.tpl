# hooks-claude-code — the mechanical push ban for L2 agents (SPEC §2.11,
# probe №7). A NEW row only enters a patch through insert: without it the
# row is silently skipped (vendor/include warns and moves on). The plugin
# resolves from the harness checkout workspace; the rules live in the
# worker home (hooks/hooks.json) and the hook runs in the session cwd —
# the home under direct invocation (§2.4).
- insert:
    - id: hooks-claude-code
      name: '@deepseek-ai/dsh-hooks-claude-code'
      config:
        configPath: hooks/hooks.json
