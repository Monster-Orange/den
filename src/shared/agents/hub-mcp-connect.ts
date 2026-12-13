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
  proven?: boolean;
  provenAt?: string;
}

export interface HubMcpCall {
  ok: boolean;
  at: string;
  error?: string;
}

const FILE = "hub-mcp.json";

export const HUB_PROOF_MS = 30_000;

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

export function noteHubMcpAnswer(
  stateDir: string,
  agentId: string,
  o: { ok: boolean; error?: string },
  askedAt?: string,
): void {
  const had = readRaw(stateDir, agentId);
  if (!o.ok && askedAt && had?.proven && (had.provenAt ?? "") >= askedAt)
    return;
  write(stateDir, agentId, {
    ...note(o),
    ...(o.ok ? { proven: false } : {}),
    ...(had?.last ? { last: had.last } : {}),
  });
}

export function noteHubMcpProof(stateDir: string, agentId: string): void {
  const had = readRaw(stateDir, agentId);
  if (!had?.ok || had.proven !== false) return;
  write(stateDir, agentId, {
    ...had,
    proven: true,
    provenAt: new Date().toISOString(),
  });
}

export function noteHubMcpAwaited(
  stateDir: string,
  rec: { id: string; startedAt: string },
): void {
  const had = readHubMcpInit(stateDir, rec.id);
  if (had && Date.parse(had.at) >= Date.parse(rec.startedAt)) return;
  noteHubMcpAnswer(stateDir, rec.id, { ok: true });
}

export function hubMcpHooks(stateDir: string) {
  return {
    onMcpInit: (
      agentId: string,
      o: { ok: boolean; error?: string },
      askedAt: string,
    ) => noteHubMcpAnswer(stateDir, agentId, o, askedAt),
    onMcpSession: (agentId: string) => noteHubMcpProof(stateDir, agentId),
    onMcpToolsList: (agentId: string, o: { ok: boolean; error?: string }) =>
      noteHubMcpTools(stateDir, agentId, o),
  };
}

export function hubMcpProven(stateDir: string, agentId: string): boolean {
  const init = readHubMcpInit(stateDir, agentId);
  return Boolean(init?.ok && init.proven !== false);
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
  now = Date.now(),
): McpLoadFailure[] {
  const init = readHubMcpInit(stateDir, rec.id);
  if (!init || Date.parse(init.at) < Date.parse(rec.startedAt)) return [];
  const unused =
    init.ok &&
    init.proven === false &&
    now - Date.parse(init.at) >= HUB_PROOF_MS;
  if (init.ok && !unused) return [];
  const error = unused
    ? "nothing from the agent after Hub answered"
    : (init.error ?? "an error");
  return [{ server: HUB_SERVER, error, at: init.at }];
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
