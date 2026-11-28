# Agents

Den's agents: who an agent is (its persona), which CLI it runs (its runtime), the record that outlives its session, and what Den adds around each launch (guardrail hooks, the OS sandbox, the env it holds back, sign-in, rotation to a fresh conversation). Joining a launch to a terminal session is left to the callers.

## Words

- **`AgentRecord`**: what an agent is and where it runs (persona, runtime, model, workspace, cwd, project, session), at `<state>/agents/<id>.json`; never its env or argv.
- **agent files**: `<state>/agent-files/<id>/`, what its runtime and hooks write: its MCP config, rotation state, `handoff.md`, compaction state.
- **persona**: who an agent is: a markdown file in Claude Code's agent format, front matter plus a body that is its role prompt; a persona-pack is a folder of them.
- **role**: a template and dispatch key (planner, orchestrator, sde, reviewer, tester, designer) with default instructions, a permission mode and a command preset.
- **`Runtime`**: the contract for the CLI an agent runs (strategy kind `runtime`): turns a persona and a workspace into argv, env and files, and says how to resume; `den-claude` is the default.
- **catalog entry**: a vendor CLI Den knows how to find (`CatalogEntry`: id, vendor, name, bins, sign-in data), shipped as data in `BUILTIN_CATALOG`.
- **guardrails**: the Den-owned instructions and Claude Code hooks (PreToolUse, Stop, PreCompact, SessionStart) added to a default-pack persona's launch, from `guardrails/`.
- **sandbox**: the OS sandbox an agent's argv is wrapped in (`sandbox-exec` on macOS, `bwrap` on Linux), so Den's state is read-only to the session.
- **env hold**: the name patterns (`*_TOKEN`, `*_SECRET`, `*_KEY`, …) and person credentials kept out of an agent's env.
- **rotation**: ending a session after a few compactions or once its pull request merged, and relaunching the role from its `handoff.md` in a fresh conversation.
- **helpers**: the subagents an agent starts in its own session, which Den shows read-only.
- **server agent**: the Den server's own agent (`SERVER_AGENT_ID`), run under the reserved scope `den-server` and in no workspace.

## Owns

- Agent records, their 0600 files in 0700 folders, removed records kept for Undo under `removed-agents/`, and the per-agent lock `agents/<id>.lock`.
- A person's own personas at `<state>/personas/<id>.md`, checked strictly field by field; built-in and distribution personas are read-only.
- The runtime registry and catalog, and each runtime's argv, MCP config, permission modes and models.
- The hooks merged into an agent's own `--settings` file, the sandbox policy, and the env hold.
- The agent order for a project, as `agents.order` in the person's `user.yml`.
- Sign-in accounts for the always-on service (the list, never a token), the agents' git signing key, the restart queue, and the compaction and instruction-size watch.

## Never does

- Start or talk to the session host: no file here imports `src/shared/sessions/client.ts` or `host.ts`; a runtime knows nothing about sessions.
- Write the person's own `~/.claude`, `~/.gitconfig` or the runtime's folder-trust file.
- Keep a sign-in token itself: tokens go to the install's secrets store through `src/shared/secrets`.
- Stop or steer an agent's helpers.
- Import anything from `src/ui`.

## Entry points

- `src/shared/agents/records.ts`: `listRecords`, `readRecord`, `writeRecord` and `AgentRecord`, list, read and save agents.
- `src/shared/agents/records.ts`: `agentFilesDir`, an agent's files folder.
- `src/shared/agents/server-agent.ts`: `isServerScope`, tells the server agent's scope from a workspace.
- `src/shared/agents/runtimes.ts`: `getRuntime` and `DEFAULT_RUNTIME_ID`, the built-in runtimes registered, and one by id.
- `src/shared/agents/personas.ts`: `loadPersonas`, every persona from the default pack, the configured packs and the person's own.
- `src/shared/agents/sandbox.ts`: `sandboxFor`, an agent's argv wrapped in the OS sandbox, or the reason it isn't.
- `src/shared/agents/rotation.ts`: `markDue`, `clearDue` and `handoffFile`, drive a session's rotation.
- `src/shared/agents/context-watch.ts`: `contextWatchSettings` and `instructionWarning`, the compaction and instruction-size watch.
