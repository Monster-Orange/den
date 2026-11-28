# Secrets

How Den reads and writes secret values without knowing where a distribution keeps them. Callers name what
they need as a `SecretRef`; the configured backend (`none`, `doppler`, `1password` or `env`) decides how to fetch it.

## Words

- **`SecretRef`**: a logical pointer to one secret, a `vault` / `item` / `field` triple with an optional flat `key`.
- **scoped ref**: a fully qualified `a/b/c` ref (`scoped: true`) where every part names a real place and no provider config fills it in.
- **`SecretsProvider`**: the contract every backend implements: `isReady`, `get`, `tryGet`, `set`, `preflight`, `runPrefix`, optional `delete`.
- **secrets strategy**: a backend registered in the strategy registry with `kind: "secrets"`, giving `create`, `label`, `cli`, `refComplete` and optional `env` and `setup`.
- **`secrets.provider`**: the setting that picks the backend: `DEN_SECRETS_PROVIDER` first, then user.yml, then the org config, then the implicit, deprecated `doppler`.
- **named secret ref**: an engine secret (`sudo`, `journeys_agent_key`) that exists only when `secrets.refs.<name>` says where it is.
- **flat key**: the single key name Doppler and env use for a ref, from `secrets.keys` or derived (`flatKeyFor`, `toEnvName`).
- **`secret_env`**: env vars a compose or service block resolves from the backend when Den starts a target; values travel only in the child's env.
- **op token source**: where the 1Password service-account token is read from: `keychain:<service>`, `file:<path>` (mode 600) or `env:<VAR>`.
- **`OpFailure`**: why an `op` call failed, mapped to a plain code; its message names the source, never the token.
- **not configured**: the one message a feature shows when its secret has no configured place (`notConfiguredMessage`).

## Owns

- Choosing and caching the active backend (`getSecretsProvider`), re-resolved when the env var or config changes.
- Reading the `secrets` block of the Den config and user.yml (`readSecretsConfig`).
- Spawning the `op` and `doppler` CLIs; the 1Password token goes only into the `op` child's env and is never cached.
- Parsing and checking `secret_env` specs and resolving them for a spawned process (`resolveSecretEnv`).
- The built-in strategy entries registered in the strategy registry.

## Never does

- Never assumes a vault, item, field or account: with no ref configured, the feature reports "not configured".
- Never returns a token or secret value inside an error, status line or message.
- Never imports from `src/ui`; it registers its backends through `src/shared/strategies/registry.ts` like any plugin.
- Never decides what a secret is for: auth, agents, stacks and the server call it with their own refs.

## Entry points

- `src/shared/secrets/index.ts`: `getSecretsProvider`, the active backend for any secret read or write.
- `src/shared/secrets/index.ts`: `readSecretsConfig`, `namedSecretRef`, look up the configured place of a named secret.
- `src/shared/secrets/index.ts`: `secretsStatus`, the backend's readiness for doctor and Settings.
- `src/shared/secrets/types.ts`: `SecretRef`, `SecretsProvider`, the contract types.
- `src/shared/secrets/secret-env.ts`: `resolveSecretEnv`, `assertSecretEnvSpec`, resolve and check `secret_env` blocks.
- `src/shared/secrets/op-token.ts`: `parseOpTokenSource`, `readOpToken`, where the 1Password token comes from.
