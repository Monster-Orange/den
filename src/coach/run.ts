import { listRecords, type AgentRecord } from "../shared/agents/records.js";
import { readAgentsConfig } from "../shared/den-config.js";
import type { UsageSource } from "../shared/usage/sources.js";
import { coachBreakdown, type CoachReport } from "./breakdown.js";
import { coachFindings } from "./findings.js";
import type { CoachSettings } from "./settings.js";
import {
  judgeSpentSince,
  recordJudgeSpend,
  writeCoachReport,
} from "./store.js";
import { checkStuck, type ReleaseStep } from "./stuck.js";
import type { NotificationStore } from "../notifications/notifications.js";
import { judgeReport, type ModelRun } from "./judge.js";

export interface CoachRunOptions {
  stateDir: string;
  settings: CoachSettings;
  now?: number;
  records?: (stateDir: string) => AgentRecord[];
  source?: (runtime: string) => UsageSource | undefined;
  rotateAfter?: () => number;
  progress?: (done: number, total: number) => void;
  judgeRun?: ModelRun;
  releaseSteps?: () => Promise<ReleaseStep[]>;
  bell?: Pick<NotificationStore, "add">;
}

function rotateLimit(): number {
  try {
    return readAgentsConfig().rotate?.afterCompactions ?? 3;
  } catch {
    return 3;
  }
}

export function stripEvidence(report: CoachReport): void {
  for (const a of report.agents) if (a.asks) delete a.asks.stats;
}

export async function runCoach(o: CoachRunOptions): Promise<CoachReport> {
  const records = (o.records ?? listRecords)(o.stateDir);
  const report = await coachBreakdown(records, {
    stateDir: o.stateDir,
    now: o.now ?? Date.now(),
    days: o.settings.window_days,
    ...(o.source ? { source: o.source } : {}),
    after: (o.rotateAfter ?? rotateLimit)(),
    sentenceWords: o.settings.findings.sentence_words,
    ...(o.progress ? { progress: o.progress } : {}),
  });
  report.findings = coachFindings(report, o.settings.findings);
  const now = Date.parse(report.ranAt);
  const judged = await judgeReport(report, o.settings.judge, o.judgeRun, {
    spentToday: judgeSpentSince(o.stateDir, now - 86_400_000),
  });
  if (judged.tokens > 0) recordJudgeSpend(o.stateDir, now, judged.tokens);
  if (o.releaseSteps && o.bell)
    checkStuck(
      o.stateDir,
      await o.releaseSteps(),
      { now, minutes: o.settings.stuck_minutes },
      o.bell,
    );
  stripEvidence(report);
  writeCoachReport(o.stateDir, report, o.settings.keep_runs);
  return report;
}
