# Reports

The Report button and `den feedback`: a person or an agent files a bug, idea or question as a GitHub issue,
optionally with a screenshot.

## Decisions

- A report is posted with the person's own GitHub sign-in. A held report shows the person
  the exact text that will be posted before it goes, and sends are capped per hour.
- Who can read the destination repository decides what happens. A public repository, or one whose
  visibility can't be told, is treated as public, and the screenshot is never posted there.
- An unknown visibility is never treated as private.
- Secrets are always scrubbed from the text. Names (the home path, host names) are scrubbed when the person
  leaves "Redact names" on. Redaction scrubs the text only: a screenshot an agent took is not masked, and
  the held action says so.
- Screenshots stay on the reporting install for a number of days the person sets (30 by default).

## Gotchas

- `src/shared/settings-cli-rows.ts` imports the screenshot and visibility limits from here, so Shared reaches
  into Reports. It predates this folder and needs its own fix: the limits belong with Settings or Shared.
- The two browser files for the Report button still live in `src/ui/server/public/`. They move here
  (`ui/`) once Den serves a domain's browser files.
- Old paths under `src/shared/` and `src/ui/` are one-line shims. New code imports from `./index.js`.
