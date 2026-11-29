import * as fs from "fs";
import * as path from "path";
import { agentFilesDir, writePrivate, type AgentRecord } from "./records.js";
import { getRuntime } from "./runtimes.js";
import { cleanName } from "./transcript-follow.js";

export {
  FOLLOW_MAX_BYTES,
  followState,
  oscTitles,
  resetFollowers,
  transcriptTitle,
} from "./transcript-follow.js";

interface Seen {
  token: string | null;
  name: string;
  at: number;
}

const seenFile = (stateDir: string, id: string) =>
  path.join(agentFilesDir(stateDir, id), "session-name.json");

function readSeen(file: string): Seen | null {
  try {
    const v = JSON.parse(fs.readFileSync(file, "utf-8")) as Partial<Seen>;
    if (typeof v.name !== "string" || typeof v.at !== "number") return null;
    return {
      token: typeof v.token === "string" ? v.token : null,
      name: v.name,
      at: v.at,
    };
  } catch {
    return null;
  }
}

function runtimeName(
  rec: AgentRecord,
  stateDir: string,
  env: NodeJS.ProcessEnv,
  now: () => number,
): Seen | null {
  const rt = getRuntime(rec.runtime);
  if (!rt?.sessionName) return null;
  const token = rec.resumeToken ?? null;
  const file = seenFile(stateDir, rec.id);
  let seen = readSeen(file);
  if (seen && seen.token !== token) seen = null;
  let name: string | null = null;
  try {
    name = cleanName(rt.sessionName(rec, env));
  } catch {
    name = null;
  }
  if (name && name === rec.peerName) name = null;
  if (name && name !== seen?.name) {
    seen = { token, name, at: now() };
    try {
      writePrivate(file, JSON.stringify(seen) + "\n");
    } catch {
      /* empty */
    }
  }
  return seen;
}

export function peerSessionName(
  cli: string,
  ws: string,
  rec: Pick<AgentRecord, "id" | "displayName">,
): string {
  // eslint-disable-next-line no-control-regex
  const name = (rec.displayName ?? "").replace(/[\u0000-\u001f\u007f]/g, "");
  return `${cli}-${ws}:${name.trim() || rec.id}`;
}

export function agentSessionName(
  rec: AgentRecord,
  stateDir: string,
  env: NodeJS.ProcessEnv = process.env,
  now: () => number = Date.now,
): string | undefined {
  let rt: Seen | null = null;
  try {
    rt = runtimeName(rec, stateDir, env, now);
  } catch {
    rt = null;
  }
  const den = rec.displayName
    ? {
        name: rec.displayName,
        at: Date.parse(rec.displayNameAt ?? rec.startedAt) || 0,
      }
    : null;
  if (den && rt) return rt.at > den.at ? rt.name : den.name;
  return (den ?? rt)?.name;
}
