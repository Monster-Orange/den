# Usage

Usage reads agent runtimes' transcripts on this machine to count what each agent cost and what it came to, and builds the weekly usage report. It reads locally and sends nothing anywhere.

## Words

- **usage source**: a reader for one runtime's transcripts (`UsageSource`), registered as strategy kind `usage`; Den's built-in is `claudeCodeSource`, and a plugin adds others the same way.
- **transcript**: one runtime conversation file; a subagent's lives under its session's `subagents/` folder.
- **transcript stats**: the counts mined from one transcript (`TranscriptStats`): tokens by kind, calls by model, tool calls and errors, denials, polling, compactions, prompts, interrupts and the outcome.
- **resume token**: the agent record's `resumeToken`, the runtime's conversation id, used to find an agent's files.
- **outcome**: what a session came to: a pull request opened or merged, the last test run's result, and wall-clock time.
- **attributed**: a session whose transcripts were counted and whose outcome is known; `attributedPct` is the share.
- **weekly metrics**: the numbers to move each week (`UsageMetrics`), including `long_session_context_k` and `never_ending_reread_pct`.
- **never-ending session**: a main session that compacted more often than the rotation limit (`isNeverEnding`).
- **PR state check**: a caller-supplied function that answers a pull request's state (`PrStateCheck`).

## Owns

- The `UsageSource` interface and the registry calls that add and find sources (`registerUsageSource`, `usageSources`, `sourceFor`).
- Where Claude Code keeps its transcripts (`claudeProjectsDir`: `$CLAUDE_CONFIG_DIR/projects`, else `~/.claude/projects`).
- Mining one transcript for counts only: never a prompt's text, a command's output or a file's contents (`mineTranscript`).
- Joining usage and outcome to agent records, the weekly metrics, and the markdown report (`agentUsage`, `weeklyMetrics`, `renderReport`).

## Never does

- Never writes a file; the CLI in `src/ui/cli/usage-command.ts` decides where a report goes.
- Never asks GitHub itself: the PR state comes in as a `PrStateCheck`, which the CLI builds from `src/shared/git/gh-pr-state.ts`.
- Never imports network code or `src/ui`.
- Never mines asks and agent messages itself; a source's `asks` calls `mineAsks` from `src/shared/coach/asks.ts`.

## Entry points

- `src/shared/usage/sources.ts`: `sourceFor`, the usage source for a runtime.
- `src/shared/usage/sources.ts`: `usageSources`, every registered source, for the report and doctor.
- `src/shared/usage/report.ts`: `agentUsage`, each record's usage and outcome.
- `src/shared/usage/report.ts`: `weeklyMetrics`, `attributedPct`, the week's numbers.
- `src/shared/usage/report.ts`: `renderReport`, the report as markdown against last week's.
- `src/shared/usage/transcript.ts`: `TranscriptStats`, the per-transcript counts other domains read.
- `src/shared/usage/paths.ts`: `claudeProjectsDir`, the transcripts folder, without loading the sources.
