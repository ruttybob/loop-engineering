# worker.yaml — the single source of truth for this worker (no registry exists).
# Schema and field contract: dsh-loops/references/worker-schema.md (v1).
# Rendered from templates/worker.yaml.tpl by the looping scaffold.
id: {{id}}
mode: {{mode}}
autonomy: {{autonomy}}
dshRepo: {{dsh_repo}}
source:
  type: {{source_type}}
  config:
    repo: {{source_repo}}
trigger:
  type: {{trigger_type}}
  spec: '{{trigger_spec}}'
sink:
  type: file
  paths:
    - briefs/
artifacts:
  - name: brief
    path: briefs/
    format: md
    required: true
models:
  maker:
    provider: {{maker_provider}}
    model: {{maker_model}}
budget:
  ticksPerDay: {{budget_ticks_per_day}}
  dailyCap: {{budget_daily_cap}}
status: draft
paused: false
createdAt: '{{created_at}}'
