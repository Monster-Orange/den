import { WORKSPACE_NAME_RE } from "../sign-in/agent-actor.js";
import type { SessionInfo } from "./types.js";

export const SESSION_NAME_RE = WORKSPACE_NAME_RE;

export function sessionName(
  dist: string,
  workspace: string,
  name: string,
): string {
  if (!WORKSPACE_NAME_RE.test(workspace))
    throw new Error(
      `project "${workspace}" is not a project name (letters, digits, ".", "_", "-"; 1-64 long)`,
    );
  if (!SESSION_NAME_RE.test(name))
    throw new Error(
      `session name "${name}" must be letters, digits, ".", "_" or "-", 1-64 long, starting with a letter or digit`,
    );
  return `${dist}-${workspace}:${name}`;
}

export function parseSessionName(
  full: string,
  dist: string,
): { workspace: string; name: string } | null {
  const prefix = `${dist}-`;
  if (!full.startsWith(prefix)) return null;
  const rest = full.slice(prefix.length);
  const colon = rest.lastIndexOf(":");
  if (colon <= 0) return null;
  const workspace = rest.slice(0, colon);
  const name = rest.slice(colon + 1);
  if (!WORKSPACE_NAME_RE.test(workspace) || !SESSION_NAME_RE.test(name))
    return null;
  return { workspace, name };
}

export function inWorkspace(
  s: Pick<SessionInfo, "name">,
  dist: string,
  workspace: string,
): boolean {
  return parseSessionName(s.name, dist)?.workspace === workspace;
}

export function resolveSession(
  sessions: SessionInfo[],
  dist: string,
  target: string,
  workspace?: string,
): SessionInfo {
  const byId = sessions.find((s) => s.ref.id === target);
  if (byId) return byId;
  const matches = sessions.filter((s) => {
    const p = parseSessionName(s.name, dist);
    if (!p) return s.name === target;
    if (s.name === target) return true;
    if (`${p.workspace}:${p.name}` === target) return true;
    return p.name === target && (!workspace || p.workspace === workspace);
  });
  const running = matches.filter((s) => !s.exited);
  const pool = running.length ? running : matches;
  const names = [...new Set(pool.map((s) => s.name))];
  if (names.length === 1) return pool[pool.length - 1];
  if (!names.length)
    throw new Error(
      `no session "${target}"${workspace ? ` in ${workspace}` : ""}`,
    );
  throw new Error(
    `"${target}" names more than one session: ${names.sort().join(", ")}. Give the full name or the id.`,
  );
}
