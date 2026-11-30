
import * as fs from "fs";
import * as path from "path";
import type { HttpMethod, LedgerSource } from "../tools/ledger.js";

export type Clock = () => number;

export type JourneyEvent = { seq: number; tMs: number } & JourneyEventBody;

export type JourneyEventBody =
  | {
      kind: "run_started";
      journey: string;
      env: string;
      surface: string;
      model: string;
    }
  | { kind: "turn_started"; turn: number }
  | {
      kind: "turn_ended";
      turn: number;
      totalTokens?: number;
    }
  | {
      kind: "tool_call";
      tool: string;
      callId?: string;
      status: "running" | "completed" | "error";
      summary?: string;
      result?: string;
    }
  | { kind: "thinking"; text: string }
  | { kind: "assistant_text"; text: string }
  | {
      kind: "ledger_binding";
      resourceType: string;
      id: string;
      method: HttpMethod;
      pathValue: string;
      status: number;
      source: LedgerSource;
    }
  | {
      kind: "unmanaged_mutation";
      method: HttpMethod;
      pathValue: string;
      status: number;
      source: LedgerSource;
    }
  | { kind: "interception_error"; message: string }
  | {
      kind: "snapshot";
      action: string;
      pathValue: string | null;
      note?: string;
    }
  | {
      kind: "agent_error";
      message: string;
      code?: string;
    }
  | { kind: "run_ended"; failureKind?: string; durationMs: number };

export interface JourneyEventSink {
  emit(body: JourneyEventBody): void;
  addSecret(value: string): void;
  readonly events: readonly JourneyEvent[];
}

export interface JourneyEventBusOptions {
  filePath?: string;
  liveWriter?: (line: string) => void;
  secrets?: readonly string[];
  clock?: Clock;
}

export class EventLeakError extends Error {
  constructor() {
    super(
      "Journey event persist blocked: an event matched a live secret value. " +
        "The run fails closed (failure_kind=infra_error).",
    );
    this.name = "EventLeakError";
  }
}

export class JourneyEventBus {
  private readonly recorded: JourneyEvent[] = [];
  private readonly filePath?: string;
  private readonly liveWriter?: (line: string) => void;
  private readonly secrets: string[];
  private readonly clock: Clock;
  private readonly startedAt: number;
  private seqCounter = 0;

  constructor(options: JourneyEventBusOptions = {}) {
    this.filePath = options.filePath;
    this.liveWriter = options.liveWriter;
    this.secrets = (options.secrets ?? []).filter((v) => v.length > 0);
    this.clock = options.clock ?? Date.now;
    this.startedAt = this.clock();
    if (this.filePath !== undefined) {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    }
  }

  get events(): readonly JourneyEvent[] {
    return this.recorded;
  }

  addSecret(value: string): void {
    if (value.length > 0 && !this.secrets.includes(value)) {
      this.secrets.push(value);
    }
  }

  private redact(text: string): string {
    let out = text;
    for (const secret of this.secrets) {
      out = out.split(secret).join("[REDACTED]");
    }
    return out;
  }

  emit(body: JourneyEventBody): void {
    const redactedBody = redactEventStrings(body, (t) => this.redact(t));
    const event: JourneyEvent = {
      seq: this.seqCounter++,
      tMs: this.clock() - this.startedAt,
      ...redactedBody,
    };
    const line = JSON.stringify(event);
    for (const secret of this.secrets) {
      if (line.includes(secret)) {
        throw new EventLeakError();
      }
    }
    this.recorded.push(event);
    if (this.filePath !== undefined) {
      fs.appendFileSync(this.filePath, `${line}\n`);
    }
    this.liveWriter?.(formatLiveLine(event));
  }
}

function redactEventStrings(
  body: JourneyEventBody,
  fn: (t: string) => string,
): JourneyEventBody {
  switch (body.kind) {
    case "tool_call":
      return {
        ...body,
        summary: body.summary === undefined ? undefined : fn(body.summary),
        result: body.result === undefined ? undefined : fn(body.result),
      };
    case "thinking":
    case "assistant_text":
      return { ...body, text: fn(body.text) };
    case "interception_error":
      return { ...body, message: fn(body.message) };
    case "agent_error":
      return { ...body, message: fn(body.message) };
    default:
      return body;
  }
}

export function formatLiveLine(event: JourneyEvent): string {
  const t = `${(event.tMs / 1000).toFixed(1)}s`;
  switch (event.kind) {
    case "run_started":
      return `  [${t}] ▶ ${event.journey} (${event.surface}) model=${event.model}`;
    case "turn_started":
      return `  [${t}] turn ${event.turn}`;
    case "turn_ended":
      return `  [${t}] turn ${event.turn} ended${
        event.totalTokens !== undefined ? ` (${event.totalTokens} tok)` : ""
      }`;
    case "tool_call": {
      const icon =
        event.status === "completed"
          ? "✓"
          : event.status === "error"
            ? "✗"
            : "…";
      const parts = [`  [${t}] ${icon} ${event.tool}`];
      if (event.summary) parts.push(event.summary);
      if (event.result) parts.push(`→ ${event.result}`);
      return parts.join(" ");
    }
    case "thinking":
      return `  [${t}] 💭 ${truncate(event.text, 100)}`;
    case "assistant_text":
      return `  [${t}] 🗣  ${truncate(event.text, 100)}`;
    case "ledger_binding":
      return `  [${t}] 🔗 bound ${event.resourceType}=${event.id} (${event.method} ${event.pathValue} → ${event.status})`;
    case "unmanaged_mutation":
      return `  [${t}] ⚠ unmanaged ${event.method} ${event.pathValue} → ${event.status}`;
    case "interception_error":
      return `  [${t}] ⚠ interception error: ${truncate(event.message, 120)}`;
    case "snapshot":
      return `  [${t}] 📸 ${event.action}${
        event.pathValue === null
          ? ` (no frame${event.note ? `: ${event.note}` : ""})`
          : ""
      }`;
    case "agent_error":
      return `  [${t}] ✗ agent error${event.code ? ` [${event.code}]` : ""}: ${truncate(event.message, 200)}`;
    case "run_ended":
      return `  [${t}] ■ ended${event.failureKind ? ` (${event.failureKind})` : " (ok)"} in ${event.durationMs}ms`;
    default: {
      const _never: never = event;
      return String(_never);
    }
  }
}

function truncate(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`;
}
