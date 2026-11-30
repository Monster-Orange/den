
import type { JourneyBudgets } from "../spec/schema.js";
import type { SnapshotIndexEntry } from "../tools/snapshot-store.js";

const ERROR_PAGE_MARKERS =
  /something went wrong|an error occurred|page not found|internal server error|service unavailable/i;

const LATENCY_OUTLIER_FACTOR = 2;

const BROWSER_TOOL_PREFIX = "browser_";

export type FrictionSurface = "browser" | "api";
export type FrictionSeverity = "low" | "medium" | "high";
export type FrictionCategory =
  | "tool_error"
  | "tool_retry"
  | "http_error"
  | "error_page"
  | "dead_end_navigation"
  | "latency_outlier";

export interface FrictionEvidence {
  transcriptRef: string;
  snapshotPath?: string;
}

export interface FrictionPoint {
  step: number;
  surface: FrictionSurface;
  severity: FrictionSeverity;
  category: FrictionCategory;
  evidence: FrictionEvidence;
  description: string;
}

export interface ToolCallTelemetry {
  callId: string;
  durationMs: number;
}

export interface FrictionInputs {
  transcript: readonly unknown[];
  snapshotIndex: readonly SnapshotIndexEntry[];
  budgets: JourneyBudgets;
  toolTelemetry?: readonly ToolCallTelemetry[];
}

interface TerminalToolCall {
  line: number;
  callId?: string;
  name: string;
  status: "completed" | "error";
  result?: unknown;
}

function asTerminalToolCall(
  message: unknown,
  line: number,
): TerminalToolCall | undefined {
  if (typeof message !== "object" || message === null) return undefined;
  const candidate = message as {
    type?: unknown;
    call_id?: unknown;
    name?: unknown;
    status?: unknown;
    result?: unknown;
  };
  if (candidate.type !== "tool_call") return undefined;
  if (typeof candidate.name !== "string") return undefined;
  if (candidate.status !== "completed" && candidate.status !== "error") {
    return undefined;
  }
  return {
    line,
    callId:
      typeof candidate.call_id === "string" ? candidate.call_id : undefined,
    name: candidate.name,
    status: candidate.status,
    result: candidate.result,
  };
}

function surfaceOf(call: TerminalToolCall): FrictionSurface {
  return call.name.startsWith(BROWSER_TOOL_PREFIX) ? "browser" : "api";
}

function resultField(call: TerminalToolCall, field: string): unknown {
  if (typeof call.result !== "object" || call.result === null) return undefined;
  return (call.result as Record<string, unknown>)[field];
}

function httpStatusOf(call: TerminalToolCall): number | undefined {
  const status = resultField(call, "status");
  return typeof status === "number" ? status : undefined;
}

function pageSummaryOf(call: TerminalToolCall): string | undefined {
  const summary = resultField(call, "summary");
  if (typeof summary === "string") return summary;
  return typeof call.result === "string" ? call.result : undefined;
}

function callFailed(call: TerminalToolCall): boolean {
  if (call.status === "error") return true;
  const status = httpStatusOf(call);
  return status !== undefined && status >= 400;
}

function nearestSnapshotPath(
  snapshotIndex: readonly SnapshotIndexEntry[],
  ordinal: number,
): string | undefined {
  for (let seq = ordinal; seq >= 1; seq -= 1) {
    const entry = snapshotIndex.find((candidate) => candidate.seq === seq);
    if (entry?.path != null) return entry.path;
  }
  return undefined;
}

export function extractFrictionPoints(inputs: FrictionInputs): FrictionPoint[] {
  const points: FrictionPoint[] = [];
  const telemetryByCallId = new Map<string, number>(
    (inputs.toolTelemetry ?? []).map((t) => [t.callId, t.durationMs]),
  );
  const stepBudgetMs =
    (inputs.budgets.timeout_s * 1000) / inputs.budgets.max_turns;
  const latencyThresholdMs = stepBudgetMs * LATENCY_OUTLIER_FACTOR;

  const visitedUrls = new Set<string>();
  let previousCall: TerminalToolCall | undefined;
  let browserOrdinal = 0;

  const push = (
    call: TerminalToolCall,
    category: FrictionCategory,
    severity: FrictionSeverity,
    description: string,
  ): void => {
    const evidence: FrictionEvidence = {
      transcriptRef: `transcript.jsonl:${call.line}`,
    };
    if (surfaceOf(call) === "browser") {
      const snapshotPath = nearestSnapshotPath(
        inputs.snapshotIndex,
        browserOrdinal,
      );
      if (snapshotPath !== undefined) evidence.snapshotPath = snapshotPath;
    }
    points.push({
      step: call.line,
      surface: surfaceOf(call),
      severity,
      category,
      evidence,
      description,
    });
  };

  inputs.transcript.forEach((message, index) => {
    const call = asTerminalToolCall(message, index + 1);
    if (call === undefined) return;

    if (surfaceOf(call) === "browser") browserOrdinal += 1;

    if (call.status === "error") {
      push(
        call,
        "tool_error",
        "high",
        `${call.name} failed: ${JSON.stringify(call.result ?? null)}`,
      );
    }

    const httpStatus = httpStatusOf(call);
    if (call.status === "completed" && httpStatus !== undefined) {
      if (httpStatus >= 500) {
        push(
          call,
          "http_error",
          "high",
          `${call.name} returned HTTP ${httpStatus}`,
        );
      } else if (httpStatus >= 400) {
        push(
          call,
          "http_error",
          "medium",
          `${call.name} returned HTTP ${httpStatus}`,
        );
      }
    }

    if (call.status === "completed" && surfaceOf(call) === "browser") {
      const summary = pageSummaryOf(call);
      if (summary !== undefined && ERROR_PAGE_MARKERS.test(summary)) {
        push(
          call,
          "error_page",
          "medium",
          `${call.name} landed on an error page: ${summary.slice(0, 200)}`,
        );
      }
    }

    if (
      previousCall !== undefined &&
      previousCall.name === call.name &&
      callFailed(previousCall)
    ) {
      push(
        call,
        "tool_retry",
        "low",
        `${call.name} retried after a failed attempt`,
      );
    }

    if (call.name === "browser_navigate" && call.status === "completed") {
      const url = resultField(call, "url");
      if (typeof url === "string") {
        if (visitedUrls.has(url)) {
          push(
            call,
            "dead_end_navigation",
            "low",
            `navigated back to already-visited ${url} (backtracking)`,
          );
        }
        visitedUrls.add(url);
      }
    }

    if (call.callId !== undefined) {
      const durationMs = telemetryByCallId.get(call.callId);
      if (durationMs !== undefined && durationMs > latencyThresholdMs) {
        push(
          call,
          "latency_outlier",
          "medium",
          `${call.name} took ${durationMs}ms (>${Math.round(latencyThresholdMs)}ms, ` +
            `${LATENCY_OUTLIER_FACTOR}x the per-step budget)`,
        );
      }
    }

    previousCall = call;
  });

  return points;
}
