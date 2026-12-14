import * as fs from "fs";
import * as path from "path";
import { HUB_SERVER } from "../../hub-link/hub.js";
import { agentFilesDir, readRecord } from "./records.js";
import { writeFileAtomic } from "../atomic-write.js";

export interface HubMcpInit {
  ok: boolean;
  at: string;
  error?: string;
  last?: HubMcpCall;
  tools?: boolean;
  awaiting?: boolean;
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
  write(stateDir, agentId, {
    ...note(o),
    ...kept(readRaw(stateDir, agentId)),
  });
}

export function noteHubMcpAnswer(
  stateDir: string,
  agentId: string,
  o: { ok: boolean; error?: string },
): void {
  write(stateDir, agentId, {
    ...note(o),
    ...(o.ok ? { awaiting: true } : {}),
    ...kept(readRaw(stateDir, agentId)),
  });
}

export function noteHubMcpProof(stateDir: string, agentId: string): void {
  const had = readRaw(stateDir, agentId);
  const now = note({ ok: true });
  write(stateDir, agentId, {
    ...now,
    tools: true,
    ...(had?.last ? { last: had.last } : {}),
    provenAt: now.at,
  });
}

export function noteHubMcpAwaited(stateDir: string, id: string): string {
  const rec = readRecord(stateDir, id);
  const had = readHubMcpInit(stateDir, id);
  if (rec && !(had && sinceStart(had.provenAt ?? had.at, rec)))
    noteHubMcpAnswer(stateDir, id, { ok: true });
  return id;
}

export function hubMcpProven(
  stateDir: string,
  rec: { id: string; startedAt: string },
): boolean {
  return sinceStart(readRaw(stateDir, rec.id)?.provenAt, rec);
}

function sinceStart(
  at: string | undefined,
  rec: { startedAt: string },
): boolean {
  return !!at && Date.parse(at) >= Date.parse(rec.startedAt);
}

function kept(had: Partial<HubMcpInit> | null): Partial<HubMcpInit> {
  return {
    ...(had?.last ? { last: had.last } : {}),
    ...(had?.provenAt ? { provenAt: had.provenAt } : {}),
  };
}

export function hubMcpHooks(stateDir: string) {
  return {
    onMcpInit: (agentId: string, o: { ok: boolean; error?: string }) =>
      noteHubMcpAnswer(stateDir, agentId, o),
    onMcpUse: (agentId: string) => noteHubMcpProof(stateDir, agentId),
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
  if (had?.tools === false || had?.ok) noteHubMcpProof(stateDir, agentId);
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
  if (!init || !sinceStart(init.at, rec) || hubMcpProven(stateDir, rec))
    return [];
  const unused =
    init.awaiting === true && Date.now() - Date.parse(init.at) >= HUB_PROOF_MS;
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
