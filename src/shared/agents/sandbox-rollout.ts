
import { type DetailKey, line, reviewLines } from "../../approvals/review-lines.js";

export const LEGACY_SANDBOX_REASON =
  "it started before the agent sandbox; Allow Turn on in the bell, or set agents.sandbox: on in config/local/user.yml";

export const SANDBOX_ON_ACTION = "den_sandbox_on";
export const SANDBOX_ON_ACTOR = "den:sandbox";

interface WithSandbox {
  id: string;
  sandbox?: { applied: boolean; legacy?: boolean };
}

interface SandboxSettings {
  sandbox?: boolean;
  agents?: Record<string, { sandbox?: boolean } | undefined>;
}

export function isFromBefore(rec: WithSandbox): boolean {
  return rec.sandbox === undefined || rec.sandbox.legacy === true;
}

export function sandboxSetByPerson(
  cfg: SandboxSettings,
  agentId: string,
): boolean {
  return (
    cfg.sandbox !== undefined || cfg.agents?.[agentId]?.sandbox !== undefined
  );
}

export function legacyAgentIds(
  recs: readonly WithSandbox[],
  cfg: SandboxSettings,
): string[] {
  return recs
    .filter((r) => isFromBefore(r) && !sandboxSetByPerson(cfg, r.id))
    .map((r) => r.id);
}

export function isPersonal(personal?: () => boolean): boolean {
  try {
    return personal?.() === true;
  } catch {
    return false;
  }
}

export function agentsCount(n: number): string {
  return `${n} agent${n === 1 ? "" : "s"}`;
}

export type SandboxOnCheck =
  | {
      ok: true;
      args: Record<string, never>;
      summary: string;
      params: { count: string };
      details: string[];
      detailKeys: DetailKey[];
      personOnly?: true;
    }
  | { ok: false; error: string };

export interface SandboxOnOp {
  check(args: Record<string, unknown>): SandboxOnCheck;
  run(args: Record<string, unknown>): Promise<{ ok: boolean; error?: string }>;
}

export function sandboxOnHeldOp(d: {
  count: () => number;
  turnOn: () => void;
  personal?: () => boolean;
}): SandboxOnOp {
  return {
    check: () => {
      const n = d.count();
      if (n < 1)
        return {
          ok: false,
          error: "every agent here starts in the agent sandbox already",
        };
      return {
        ok: true,
        args: {},
        summary: `turn on the agent sandbox for ${agentsCount(n)} started before it (each at its next start)`,
        params: { count: String(n) },
        ...reviewLines([
          line(
            "Sets agents.sandbox: on in config/local/user.yml.",
            "ap.det.den_sandbox_on.sets",
          ),
          line(
            "Each agent goes into the sandbox at its next start; one that runs now keeps running.",
            "ap.det.den_sandbox_on.next",
          ),
          line(
            "An agent set to off in user.yml stays off.",
            "ap.det.den_sandbox_on.off",
          ),
        ]),
        ...(isPersonal(d.personal) ? {} : { personOnly: true as const }),
      };
    },
    run: async () => {
      try {
        d.turnOn();
        return { ok: true };
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      }
    },
  };
}

export interface SandboxOnQueue {
  pending(): readonly { action: string }[];
  request(r: {
    actor: string;
    action: string;
    args: Record<string, unknown>;
    summary: string;
    params?: Record<string, string>;
    details?: string[];
    detailKeys?: { key: string }[];
  }): unknown;
}

export async function askSandboxOn(
  queue: SandboxOnQueue,
  op: SandboxOnOp,
): Promise<boolean> {
  if (queue.pending().some((a) => a.action === SANDBOX_ON_ACTION)) return false;
  const c = op.check({});
  if (!c.ok) return false;
  try {
    queue.request({
      actor: SANDBOX_ON_ACTOR,
      action: SANDBOX_ON_ACTION,
      args: c.args,
      summary: c.summary,
      params: c.params,
      details: c.details,
      detailKeys: c.detailKeys,
    });
    return true;
  } catch {
    return false;
  }
}
