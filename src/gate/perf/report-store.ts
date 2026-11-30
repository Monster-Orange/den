import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import type { PerfRunReport } from "./report-types.js";
import { getDistRoot } from "../../shared/paths.js";
import { buildPerfRunReport, type K6Summary } from "./report-normalizer.js";
import {
  PERF_CURRENT_REPORT_DIR,
  PERF_CURRENT_REPORT_FILE,
  getPerfSummaryArtifactPath,
} from "./report-paths.js";

interface WriteCurrentPerfRunReportInput {
  rootDir?: string;
  environment: string;
  modules: string[];
  startedAt?: string;
  finishedAt?: string;
}

export function writeCurrentPerfRunReport(
  input: WriteCurrentPerfRunReportInput,
): PerfRunReport {
  const rootDir = input.rootDir ?? getDistRoot();
  const report = buildPerfRunReport({
    environment: input.environment,
    modules: input.modules.map((moduleName) => ({
      module: moduleName,
      summary: readSummaryArtifact(rootDir, moduleName),
      artifactPath: getPerfSummaryArtifactPath(moduleName),
      startedAt: input.startedAt,
      finishedAt: input.finishedAt,
    })),
    startedAt: input.startedAt,
    finishedAt: input.finishedAt,
  });

  fs.mkdirSync(path.join(rootDir, PERF_CURRENT_REPORT_DIR), {
    recursive: true,
  });
  writeFileAtomic(
    path.join(rootDir, PERF_CURRENT_REPORT_FILE),
    JSON.stringify(report, null, 2),
  );

  return report;
}

export function loadCurrentPerfRunReport(
  rootDir = getDistRoot(),
): PerfRunReport | null {
  const reportPath = path.join(rootDir, PERF_CURRENT_REPORT_FILE);
  if (!fs.existsSync(reportPath)) {
    return null;
  }

  try {
    return JSON.parse(fs.readFileSync(reportPath, "utf-8")) as PerfRunReport;
  } catch {
    return null;
  }
}

export function resetCurrentPerfRunReport(rootDir = getDistRoot()): void {
  try {
    fs.rmSync(path.join(rootDir, PERF_CURRENT_REPORT_FILE), { force: true });
  } catch {
    /* empty */
  }
  try {
    const dir = path.join(rootDir, PERF_CURRENT_REPORT_DIR);
    for (const entry of fs.readdirSync(dir)) {
      if (entry.endsWith(".summary.json")) {
        fs.rmSync(path.join(dir, entry), { force: true });
      }
    }
  } catch {
    /* empty */
  }
}

function readSummaryArtifact(rootDir: string, moduleName: string): K6Summary {
  const artifactPath = path.join(
    rootDir,
    getPerfSummaryArtifactPath(moduleName),
  );
  if (!fs.existsSync(artifactPath)) {
    throw new Error(`Missing k6 summary artifact for module "${moduleName}"`);
  }

  return JSON.parse(fs.readFileSync(artifactPath, "utf-8")) as K6Summary;
}
