import type { RuntimeCopy } from "../shared/agents/runtime-search.js";

export class AgentError extends Error {
  readonly status: number;
  readonly usage: boolean;
  readonly code?: string;
  readonly hints: string[];
  readonly running?: { id: string; sessionId: string };
  readonly job?: { minutes: number; command?: string };
  readonly quarantined?: QuarantinedRuntime;
  constructor(
    message: string,
    o: {
      status?: number;
      usage?: boolean;
      code?: string;
      hints?: string[];
      running?: { id: string; sessionId: string };
      job?: { minutes: number; command?: string };
      quarantined?: QuarantinedRuntime;
    } = {},
  ) {
    super(message);
    this.name = "AgentError";
    this.status = o.status ?? (o.usage ? 400 : 409);
    this.usage = o.usage ?? false;
    this.code = o.code;
    this.hints = o.hints ?? [];
    if (o.running) this.running = o.running;
    if (o.job) this.job = o.job;
    if (o.quarantined) this.quarantined = o.quarantined;
  }
}

export interface QuarantinedRuntime {
  runtime: string;
  name: string;
  path: string;
  dir: string;
  scope: "global" | "workspace";
  setting: string;
  others: RuntimeCopy[];
}

export const RUNTIME_QUARANTINED = "runtime_quarantined";

export const usage = (message: string, status = 400) =>
  new AgentError(message, { usage: true, status });
export const refused = (message: string, hints: string[] = [], status = 409) =>
  new AgentError(message, { status, hints });
