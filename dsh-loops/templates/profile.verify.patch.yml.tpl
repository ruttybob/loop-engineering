# profile.verify.patch.yml — the verifier half of worker {{id}} (SPEC §2.10).
# Applied AFTER profile.patch.yml on the verifier invocation
# (--patch profile.patch.yml --patch profile.verify.patch.yml): later rows
# win key-by-key, so this file carries only the verifier's deltas. The
# sandbox root, sealed settings, permission table, skill roots and the
# session/storage roots are inherited from the maker patch.
- id: agent-default-model
  config:
    provider: {{verifier_provider}}
    model: {{verifier_model}}
# Structural file tools are off for the checker: it reads (bash, search) and
# runs commands, but cannot rewrite the thing it judges. The verdict file is
# written via bash inside the sandbox root, so nothing is lost.
- id: tool-fs
  disabled: true
