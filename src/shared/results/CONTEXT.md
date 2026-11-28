# Test results

Pillar test results kept as JSON Lines files, one file per pillar, environment and day, and the queries the
CLI runs over them: summaries, flaky tests and trends.

## Words

- **`TestResult`**: one test's outcome row, with its pillar, environment, status and timestamp.
- **`Pillar`**: the kind of test a result came from; the first part of a results file's name.
- **results file**: `<pillar>-<environment>-<YYYY-MM-DD>.jsonl` in the results folder, one result per line.
- **index**: `index.json` in the results folder: each `pillar:environment` pair's latest file and update time.
- **`QueryFilters`**: the filters a query takes: pillar, environment, date range, status, user.
- **`TestSummary`**: counts for a pillar and environment over the last days.
- **`FlakyTest`**: a test with both passes and failures across at least three runs, with its failure rate.
- **`TrendData`**: per-day figures for a chart.

## Owns

- The results folder (default `./results`): appending result lines and updating `index.json`.
- Writing `index.json` atomically (a temp file, then rename), and refusing to overwrite one that isn't an object.
- Reading results files newest first, skipping a file it can't read with a warning.
- The flaky rule: failures above zero and below the run count, with three runs or more.

## Never does

- Never imports `src/ui`: the results viewer lives in `src/ui/cli/results-viewer.ts`.
- Never runs a test: pillars (`src/pillars/browser`, `src/pillars/journeys`, `src/pillars/security`) and `src/shared/reporting/jsonl-reporter.ts` hand it rows.
- Never fails a test run over the index: an index error is logged and the result line stays written.

## Entry points

- `src/shared/results/result-writer.ts`: `resultWriter`, the shared writer pillars and reporters call `writeResult` on.
- `src/shared/results/result-writer.ts`: `ResultWriter`, a writer for another results folder.
- `src/shared/results/result-reader.ts`: `resultReader`, the shared reader for `query`, `getSummary`, `getFlakyTests` and `getTrends`.
- `src/shared/results/result-reader.ts`: `ResultReader`, `QueryFilters`, a reader for another folder and its filter shape.
