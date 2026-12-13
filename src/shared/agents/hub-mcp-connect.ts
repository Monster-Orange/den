import * as fs from "fs";
import * as path from "path";
import { HUB_SERVER } from "../../hub-link/hub.js";
import { agentFilesDir } from "./records.js";
import { writeFileAtomic } from "../atomic-write.js";

export interface HubMcpInit {
  ok: boolean;
  at: string;
  error?: string;
  last?: HubMcpCall;
  tools?: boolean;
}

export interface HubMcpCall {
  ok: boolean;
  at: string;
  error?: string;
}

const FILE = "hub-mcp.json";

export function noteHubMcpInit(
  stateDir: string,
  agentId: string,
  o: { ok: boolean; error?: string },
): void {
  const last = readRaw(stateDir, agentId)?.last;
  write(stateDir, agentId, {
    ...note(o),
    ...(last ? { last } : {}),
  });
}

export function hubMcpHooks(stateDir: string) {
  return {
    onMcpInit: (agentId: string, o: { ok: boolean; error?: string }) =>
      noteHubMcpInit(stateDir, agentId, o),
    onMcpToolsList: (agentId: string, o: { ok: boolean; error?: string }) =>
      noteHubMcpTools(stateDir, agentId, o),
  };
}

export function noteHubMcpCall(
  stateDir: string,
  agentId: string,
  o: { ok: boolean; error?: string },
): void {
  write(stateDir, agentId, { ...readRaw(stateDir, agentId), last: note(o) });
}

export function noteHubMcpTools(
  stateDir: string,
  agentId: string,
  o: { ok: boolean; error?: string },
): void {
  const had = readRaw(stateDir, agentId);
  const last = had?.last;
  if (!o.ok) {
    write(stateDir, agentId, {
      ...note({
        ok: false,
        error: `listing Hub's tools failed (${o.error ?? "an error"})`,
      }),
      tools: false,
      ...(last ? { last } : {}),
    });
    return;
  }
  if (had?.tools === false)
    write(stateDir, agentId, {
      ...note({ ok: true }),
      tools: true,
      ...(last ? { last } : {}),
    });
  else if (had && typeof had.ok === "boolean" && had.tools !== true)
    write(stateDir, agentId, { ...had, tools: true });
}

export function hubToolsListed(stateDir: string, agentId: string): boolean {
  return readHubMcpInit(stateDir, agentId)?.tools === true;
}

export interface McpLoadFailure {
  server: string;
  error: string;
  at: string;
}

export function mcpLoadFailures(
  stateDir: string,
  rec: { id: string; startedAt: string },
): McpLoadFailure[] {
  const init = readHubMcpInit(stateDir, rec.id);
  if (!init || init.ok || Date.parse(init.at) < Date.parse(rec.startedAt))
    return [];
  return [{ server: HUB_SERVER, error: init.error ?? "an error", at: init.at }];
}

function note(o: { ok: boolean; error?: string }): HubMcpCall {
  return {
    ok: o.ok,
    at: new Date().toISOString(),
    ...(!o.ok && o.error ? { error: o.error.slice(0, 200) } : {}),
  };
}

function write(
  stateDir: string,
  agentId: string,
  v: Partial<HubMcpInit>,
): void {
  const dir = agentFilesDir(stateDir, agentId);
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = path.join(dir, FILE);
    writeFileAtomic(file, JSON.stringify(v) + "\n", { mode: 0o600 });
  } catch {
    /* empty */
  }
}

function readRaw(
  stateDir: string,
  agentId: string,
): Partial<HubMcpInit> | null {
  try {
    const v = JSON.parse(
      fs.readFileSync(
        path.join(agentFilesDir(stateDir, agentId), FILE),
        "utf8",
      ),
    ) as Partial<HubMcpInit> | null;
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}

export function readHubMcpInit(
  stateDir: string,
  agentId: string,
): HubMcpInit | null {
  const v = readRaw(stateDir, agentId);
  return v && typeof v.ok === "boolean" && typeof v.at === "string"
    ? (v as HubMcpInit)
    : null;
}

export function hubToolsFailed(
  stateDir: string,
  rec: { id: string; startedAt: string },
): boolean {
  return mcpLoadFailures(stateDir, rec).some((f) => f.server === HUB_SERVER);
}
