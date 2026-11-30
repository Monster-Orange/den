# Secrets

## Decisions

- Den never assumes its own secret store reaches a distribution. Each distribution names its store (none, env, 1Password, Doppler) in its own config, and "none" is a real choice, not an error.
- The index is the domain's face for other domains. The CLI preflight and the state-folder held change are not in it: their callers import them directly, so a store-level importer never pulls in CLI or route code.
- The old paths under `src/shared/`, `src/shared/secrets/`, `src/ui/cli/` and `src/ui/server/` are one-line shims left by the move. New code imports from `src/secrets/`. The shims go in a later PR, once no open PR imports the old paths.

## Gotchas

- A secret's value never goes to a log or an agent. Code that prints anything that may hold one passes it through the masking in `secret-values` (values Den has seen) and `redact` (shapes that look like secrets) first.
- The 1Password store uses the person's own account or a service-account token. Never write code that drops the token from the environment to act as the person.
