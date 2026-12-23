import * as fs from "fs";
import type * as http from "http";
import * as os from "os";
import * as path from "path";
import { readBody, sendJson } from "../ui/server/http-helpers.js";
import {
  addReadGrant,
  readGrantRefused,
  realPath,
  readGrants,
  removeReadGrant,
} from "./read-grants.js";

export interface ReadsRouteDeps {
  stateDir: string;
  home?: string;
  projectExists: (ws: string) => boolean;
  agentsOf: (ws: string) => { id: string; name: string }[];
  isAgent: (req: http.IncomingMessage) => boolean;
  restart: (id: string, ws: string) => Promise<unknown>;
  stopped: (id: string) => boolean;
  log: (line: string) => void;
  now?: () => string;
}

export async function agentReadsRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  ws: string,
  d: ReadsRouteDeps,
): Promise<true> {
  const fail = (status: number, code: string, error: string) => {
    sendJson(res, { ok: false, code, error }, status);
    return true as const;
  };
  if (req.method !== "GET" && req.method !== "POST")
    return fail(405, "method_not_allowed", "GET or POST");
  if (!d.projectExists(ws)) return fail(404, "not_found", `no project "${ws}"`);
  const home = d.home ?? os.homedir();
  const short = (p: string) =>
    p.startsWith(home + path.sep) ? `~/${p.slice(home.length + 1)}` : p;
  const agents = d.agentsOf(ws);
  if (req.method === "GET") {
    sendJson(res, {
      ok: true,
      agents: agents.map((a) => ({
        ...a,
        reads: readGrants(d.stateDir, { workspace: ws, agent: a.id }).map(
          (g) => ({ ...g, shown: short(g.path) }),
        ),
      })),
    });
    return true;
  }
  if (d.isAgent(req))
    return fail(
      403,
      "person_only",
      "only a person can change what an agent may read here",
    );
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(await readBody(req)) as Record<string, unknown>;
  } catch {
    body = {};
  }
  const agent = String(body?.agent ?? "");
  const asked = String(body?.path ?? "").trim();
  if (!agents.some((a) => a.id === agent))
    return fail(404, "not_found", `no agent "${agent}" in project "${ws}"`);
  const target = asked.startsWith("~/")
    ? path.join(home, asked.slice(2))
    : asked;
  if (!path.isAbsolute(target))
    return fail(400, "bad_path", "Give a full path, or one under ~/.");
  const who = { workspace: ws, agent };
  if (body.remove === true) removeReadGrant(d.stateDir, who, target);
  else {
    if (readGrantRefused(target, { stateDir: d.stateDir, home }))
      return fail(400, "grant_closed", "No setting can open this path.");
    const stat = fs.statSync(target, { throwIfNoEntry: false });
    if (!stat) return fail(400, "bad_path", "Nothing is at that path.");
    addReadGrant(d.stateDir, who, {
      path: realPath(target),
      ...(stat.isFile() ? { file: true as const } : {}),
      by: "person",
      at: (d.now ?? (() => new Date().toISOString()))(),
    });
  }
  if (!d.stopped(agent))
    void d
      .restart(agent, ws)
      .catch((e) =>
        d.log(
          `  ⚠ what ${agent} may read changed, but it didn't restart: ${(e as Error).message}. Restart it from the Agents page`,
        ),
      );
  sendJson(res, { ok: true });
  return true;
}
