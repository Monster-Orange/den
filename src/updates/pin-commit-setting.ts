import { readServerAgentConfig } from "../shared/den-config.js";
import { getStateDir } from "../shared/paths.js";
import { TEAM_VERSIONS, type TeamVersion } from "./maintainer.js";
import { readCheckState, type CheckState } from "./update-check-state.js";

export const UPDATE_KEYS = [
  "server_agent.self_update",
  "server_agent.pin_commit",
  "server_agent.team_version",
];

export function serverAgentSettings(): {
  server_agent_self_update: "ask" | "auto";
  server_agent_self_update_from: "user" | "org" | "default";
  server_agent_pin_commit: "push" | "pr" | "off";
  server_agent_team_version: TeamVersion;
  server_agent_maintainer: string | null;
  server_agent_role: "lead" | "follower";
  update_check: CheckState | null;
} {
  let config: ReturnType<typeof readServerAgentConfig> | null = null;
  try {
    config = readServerAgentConfig();
  } catch {
    config = null;
  }
  return {
    server_agent_self_update: config?.selfUpdate === "auto" ? "auto" : "ask",
    server_agent_self_update_from: config?.selfUpdateFrom ?? "default",
    server_agent_pin_commit: config?.pinCommit ?? "push",
    server_agent_team_version: config?.teamVersion ?? "ask",
    server_agent_maintainer: config?.maintainer ?? null,
    server_agent_role: config?.role ?? "follower",
    update_check: readCheckState(getStateDir()),
  };
}

export function patchPinCommit(
  user: { server_agent?: unknown },
  value: unknown,
): { ok: true } | { ok: false; error: string } {
  if (value === undefined) return { ok: true };
  if (value !== null && value !== "push" && value !== "pr" && value !== "off")
    return {
      ok: false,
      error: "server_agent.pin_commit: push, pr, off or null",
    };
  const sa = { ...((user.server_agent as Record<string, unknown>) ?? {}) };
  if (value === null) delete sa.pin_commit;
  else sa.pin_commit = value;
  if (Object.keys(sa).length) user.server_agent = sa;
  else delete user.server_agent;
  return { ok: true };
}

export function patchTeamVersion(
  user: { server_agent?: unknown },
  value: unknown,
): { ok: true } | { ok: false; error: string } {
  if (value === undefined) return { ok: true };
  if (value !== null && !TEAM_VERSIONS.includes(value as TeamVersion))
    return {
      ok: false,
      error: "server_agent.team_version: notify, ask, auto, off or null",
    };
  const sa = { ...((user.server_agent as Record<string, unknown>) ?? {}) };
  if (value === null) delete sa.team_version;
  else sa.team_version = value;
  if (Object.keys(sa).length) user.server_agent = sa;
  else delete user.server_agent;
  return { ok: true };
}

export function patchSelfUpdate(
  user: { server_agent?: unknown },
  value: unknown,
): { ok: true } | { ok: false; error: string } {
  if (value === undefined) return { ok: true };
  const v = value ?? "ask";
  if (v !== "ask" && v !== "auto")
    return {
      ok: false,
      error: "server_agent_self_update is ask, auto or null",
    };
  const sa = { ...((user.server_agent as Record<string, unknown>) ?? {}) };
  delete sa.self_update_from;
  sa.self_update = v;
  user.server_agent = sa;
  return { ok: true };
}

export function patchUpdatePins(
  user: { server_agent?: unknown },
  body: {
    server_agent_pin_commit?: unknown;
    server_agent_team_version?: unknown;
  },
): { ok: true } | { ok: false; error: string } {
  const pin = patchPinCommit(user, body.server_agent_pin_commit);
  return pin.ok ? patchTeamVersion(user, body.server_agent_team_version) : pin;
}
