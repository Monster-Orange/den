# Perf reports

Perf reports turn k6 run summaries into one normalized report for the current perf run, and locate a distribution's k6 suites. Running k6 itself is left to the perf pillar.

## Words

- **perf module**: one k6 suite, kept at `<dist root>/tests/pillars/perf/<module>/test.js`.
- **k6 summary**: k6's JSON summary for one module (`K6Summary`), saved as `<module>.summary.json`.
- **run report**: the normalized report for one run across modules (`PerfRunReport`).
- **module run report**: one module's part of the run report (`PerfModuleRunReport`).
- **threshold result**: one k6 threshold, its expression and whether it passed (`PerfThresholdResult`).
- **metric summary**: one k6 metric's values, labelled (`PerfMetricSummary`).
- **current report**: the run report at `.perf-report/current/report.json` under the distribution root.
- **optional field**: a launch field a perf test declares (`PerfOptionalField`), turned into env vars for that test's k6 process.

## Owns

- The `.perf-report/current/` folder: the current `report.json` and each module's summary file path.
- The normalized report shape (`report-types.ts`) and how a k6 summary maps onto it (`normalizeK6Summary`, `buildPerfRunReport`).
- Resetting, writing and loading the current report (`report-store.ts`).
- The pure resolver from optional fields and values to an env map (`resolveFieldEnv`), with no I/O.
- Where a distribution keeps its perf suites (`test-paths.ts`).

## Never does

- Never runs k6 or picks modules; `src/pillars/perf/run.ts` does that and calls in here.
- Never imports `src/ui` or `src/pillars`; the web server and CLI read the report through `loadCurrentPerfRunReport`.
- Never renders the form for optional fields; the web UI does, and passes raw values in.

## Entry points

- `src/shared/perf/report-store.ts`: `writeCurrentPerfRunReport`, builds and writes the current report from the module summaries.
- `src/shared/perf/report-store.ts`: `loadCurrentPerfRunReport`, reads the current report for the web server.
- `src/shared/perf/report-store.ts`: `resetCurrentPerfRunReport`, clears the current report before a run.
- `src/shared/perf/report-paths.ts`: `PERF_CURRENT_REPORT_DIR`, `getPerfSummaryArtifactPath`, where a module's summary goes.
- `src/shared/perf/test-paths.ts`: `getPerfTestsRoot`, `getPerfTestFile`, a distribution's perf suites and a module's entry file.
- `src/shared/perf/optional-fields.ts`: `resolveFieldEnv`, a test's optional fields as env vars.
