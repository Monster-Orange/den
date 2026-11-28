# Test result reporters

Two reporters for test results: a Playwright reporter that writes each result as a JSONL row, and a Slack reporter that posts run summaries and failures to a webhook.

## Words

- **JSONL reporter**: `JSONLReporter`, a Playwright `Reporter` that writes one result row per finished test.
- **result row**: one test's record (time, pillar, environment, test, status, duration, user, error, screenshot and trace paths) handed to `resultWriter`.
- **pillar**: the kind of test (`browser`, `api`, `perf`, `smoke`, `journeys`, else `synthetic`), read from the test file's path.
- **environment**: the target, from `TEST_ENV`, else `local`.
- **Slack reporter**: `SlackReporter`, which sends messages through a Slack incoming webhook.
- **Slack config**: `SlackConfig`, read from `config/slack.json` under the working directory: webhook URL, channel, which events notify, and the failure threshold.
- **test summary**: a run's totals (`TestSummary`), posted by `sendTestSummary` when the config says to.
- **test failure**: one failed test, posted by `sendTestFailure` with its error cut short.

## Owns

- Mapping a Playwright test file path to its pillar and display path.
- The Slack message layout for summaries and failures, and the rules for when to notify (`shouldNotify`).
- Reading `config/slack.json`; it never writes there.

## Never does

- Never writes the JSONL file itself: rows go through `src/shared/results/result-writer.ts`.
- Never lets a write error fail a test: the JSONL reporter logs a warning and goes on.
- Never posts when the config is missing, disabled or still holds the placeholder webhook URL.
- Never imports `src/ui` or `src/pillars`.

## Entry points

- `src/shared/reporting/jsonl-reporter.ts`: `JSONLReporter` (default export), the Playwright reporter class.
- `src/shared/reporting/slack-reporter.ts`: `SlackReporter`, `loadConfig` then `sendTestSummary` or `sendTestFailure`.
- `src/shared/reporting/slack-reporter.ts`: `slackReporter`, a shared instance.
- `src/shared/reporting/slack-reporter.ts`: `SlackConfig`, the shape of `config/slack.json`.
