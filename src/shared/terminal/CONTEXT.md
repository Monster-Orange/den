# Terminal tabs

Opens, finds and closes a tab in the person's macOS terminal app (iTerm2 or Apple Terminal) through AppleScript, so a service can run in a visible tab instead of as a daemon.

## Words

- **`TerminalApp`**: the terminal Den can drive, `"iterm2"` or `"terminal"` (Apple Terminal).
- **tab id**: how a tab is found again: an iTerm2 session id, or an Apple Terminal tab's tty.
- **`OpenTabOptions`**: what to run in a new tab: `cmd`, `cwd`, an optional `label`, app and `env`.
- **`OpenedTab`**: the app and tab id that `openTab` returns, for the caller to keep.
- **tab env**: non-secret variables exported in the tab before `cmd`, since a tab is a fresh login shell; they land in its shell history.
- **automation help**: the error text that points the person to System Settings > Privacy & Security > Automation when AppleScript is refused.

## Owns

- The AppleScript that opens a tab, runs a command in it, checks a tab still exists and closes it.
- Building the tab's command line: `export` lines, `cd <cwd>`, then the command, each value shell-quoted.
- Picking the terminal app: the configured key, else iTerm2 when `/Applications/iTerm.app` exists, else Apple Terminal.
- Refusing a configured terminal it can't drive (Ghostty and any other key), with a message naming the supported ones.

## Never does

- Keep a record of open tabs: the tab registry (`cli-tabs.json`) is written by `src/shared/cli-tabs.ts`.
- Decide which service runs in a tab or with what env: `src/shared/environment-manager/service-runner.ts` does.
- Pass secrets: callers keep secret values out of the tab env.
- Import anything from `src/ui`.

## Entry points

- `src/shared/terminal/tabs.ts`: `openTab`, opens a tab that runs a command in a folder and returns its `OpenedTab`.
- `src/shared/terminal/tabs.ts`: `closeTab`, closes a tab by its id.
- `src/shared/terminal/tabs.ts`: `tabExists`, tells whether a recorded tab is still open.
- `src/shared/terminal/tabs.ts`: `resolveTerminalApp`, turns the configured terminal key into a `TerminalApp`, or throws.
- `src/shared/terminal/tabs.ts`: `shellQuote`, single-quotes a value for a POSIX shell.
