import { readDenConfig, type DenConfig } from "../shared/den-config.js";
import {
  SERVER_AGENT_ID,
  isServerScope,
} from "../shared/agents/server-agent.js";
import { isPersonal } from "../shared/agents/sandbox-rollout.js";
import { stableNotOlder } from "./den-update.js";
import type { TeamVersion } from "./maintainer.js";
import type { PinStep } from "./pin-commit.js";

export const UPDATE_ALLOW_WAIT_MINUTES_DEFAULT = 60;

export function readUpdateAllowWaitMs(
  config: DenConfig = readDenConfig(),
): number {
  const m = config.server_agent?.update_allow_wait_minutes;
  if (
    m !== undefined &&
    (typeof m !== "number" || !Number.isFinite(m) || m < 0)
  )
    throw new Error(
      `server_agent.update_allow_wait_minutes: minutes, 0 or more (got ${JSON.stringify(m)})`,
    );
  return Math.round((m ?? UPDATE_ALLOW_WAIT_MINUTES_DEFAULT) * 60_000);
}

export function allowWait(maxMs: () => number, now: () => number) {
  let since: { version: string; at: number } | null = null;
  return {
    over(version: string): boolean {
      if (since?.version !== version) since = { version, at: now() };
      return now() - since.at >= maxMs();
    },
    reset(): void {
      since = null;
    },
  };
}

export function selfUpdates(d: {
  config: () => {
    role: "lead" | "follower";
    selfUpdate: "ask" | "auto";
    teamVersion: TeamVersion;
    updateCheckMs: number;
  };
  problem: () => string | null;
}): boolean {
  try {
    const c = d.config();
    const mode = c.role === "lead" ? c.selfUpdate : c.teamVersion;
    return mode === "auto" && c.updateCheckMs > 0 && d.problem() === null;
  } catch {
    return false;
  }
}

export const SELF_UPDATES_NOTE =
  "Den updates itself on this install, at a quiet moment after a release. Nothing was asked of your person, and nothing ran now: carry on with your work.";

export function projectAsksForLatest(
  version: string,
  who: { agent?: string; project?: string } | undefined,
): boolean {
  return (
    version === "latest" &&
    !!who?.agent &&
    !(who.agent === SERVER_AGENT_ID && isServerScope(who.project))
  );
}

export function updateAskRules(
  version: string,
  who: { agent?: string; project?: string } | undefined,
  d: {
    installPersonal?: () => boolean;
    denVersion?: () => string | null;
    selfUpdates?: () => boolean;
  },
): { personOnly?: true; answered?: Record<string, unknown> } {
  const personOnly =
    isPersonal(d.installPersonal) &&
    !(
      who?.agent === SERVER_AGENT_ID &&
      isServerScope(who.project) &&
      (version === "latest" ||
        stableNotOlder(version, d.denVersion?.() ?? null))
    );
  return {
    ...(personOnly ? { personOnly: true as const } : {}),
    ...(projectAsksForLatest(version, who) && d.selfUpdates?.()
      ? { answered: { ok: true, selfUpdates: true, note: SELF_UPDATES_NOTE } }
      : {}),
  };
}

export function pinNeedsNoBell(step: PinStep, updatesItself: boolean): boolean {
  return updatesItself && step.did === "pushed" && !step.why;
}
