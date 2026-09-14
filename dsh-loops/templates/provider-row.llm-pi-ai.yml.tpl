# pi-ai route for the maker model. `settings: disabled` (row above) seals the
# user settings layer, so the composition owns the route set: without this row
# no pi-ai route registers and `agent-default-model` points nowhere (Task 9
# probe: llm-pi-ai Config — providers dict keyed by route; a catalog route
# needs no api/baseURL/apiKeyEnv, key resolution stays with the catalog).
# `reasoning: low` pins the pi-ai thinking level (valid for the zai family:
# low/high/max; a route without `low` must drop the pin at render time).
- id: llm-pi-ai
  config:
    providers:
      {{maker_provider}}:
        reasoning: low
