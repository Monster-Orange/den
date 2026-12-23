import { createHash, randomBytes } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { AGENT_ACTOR_RE, WORKSPACE_NAME_RE } from "./agent-actor.js";
import { sessionPaths } from "../sessions/paths.js";
import { writeFileAtomic } from "../shared/atomic-write.js";

export const ACTOR_TOKEN_PREFIX = "den_at_";
export const ACTOR_TOKEN_ENV = "DEN_ACTOR_TOKEN";
export const ACTOR_TOKEN_FILE_ENV = "DEN_ACTOR_TOKEN_FILE";
export const PERSON_TOKEN_ENV = "DEN_PERSON_TOKEN";
export const TEST_PERSON_ENV = "DEN_TEST_PERSON";
export const ACTOR_TOKENS_FILE = "actor-tokens.json";

const TOKEN_RE = /^den_at_[A-Za-z0-9_-]{43}$/;
const PERSON_PREFIX = "den_pt_";
const SECRET_FILE = "web.secret";

export interface ActorTokenRecord {
  actor: `agent:${string}`;
  workspace: string;
  grants: string[];
  session: { name: string; id?: string };
  createdAt: string;
  revokedAt?: string;
}

interface StoreFile {
  v: 1;
  tokens: Record<string, ActorTokenRecord>;
}

export function actorTokensPath(stateDir: string): string {
  return path.join(stateDir, ACTOR_TOKENS_FILE);
}

export function actorTokenKey(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function isActorTokenShape(v: string | undefined): v is string {
  return typeof v === "string" && TOKEN_RE.test(v);
}

function load(stateDir: string): StoreFile {
  try {
    const raw = JSON.parse(
      fs.readFileSync(actorTokensPath(stateDir), "utf-8"),
    ) as Partial<StoreFile>;
    const tokens =
      raw.tokens && typeof raw.tokens === "object" && !Array.isArray(raw.tokens)
        ? raw.tokens
        : {};
    return { v: 1, tokens };
  } catch {
    return { v: 1, tokens: {} };
  }
}

function save(stateDir: string, data: StoreFile): void {
  fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  const file = actorTokensPath(stateDir);
  writeFileAtomic(file, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
}

export function mintActorToken(
  stateDir: string,
  o: {
    agentId: string;
    workspace: string;
    grants?: readonly string[];
    sessionName: string;
  },
): { token: string; key: string } {
  const actor = `agent:${o.agentId}` as const;
  if (!AGENT_ACTOR_RE.test(actor))
    throw new Error(`"${o.agentId}" is not an agent id`);
  if (!WORKSPACE_NAME_RE.test(o.workspace))
    throw new Error(`"${o.workspace}" is not a project name`);
  const token = ACTOR_TOKEN_PREFIX + randomBytes(32).toString("base64url");
  const key = actorTokenKey(token);
  const data = load(stateDir);
  data.tokens[key] = {
    actor,
    workspace: o.workspace,
    grants: (o.grants ?? []).filter((g) => WORKSPACE_NAME_RE.test(g)),
    session: { name: o.sessionName },
    createdAt: new Date().toISOString(),
  };
  save(stateDir, data);
  return { token, key };
}

export function bindActorSession(
  stateDir: string,
  key: string,
  sessionId: string,
): void {
  const data = load(stateDir);
  const rec = data.tokens[key];
  if (!rec) return;
  rec.session = { ...rec.session, id: sessionId };
  for (const [k, r] of Object.entries(data.tokens))
    if (k !== key && r.actor === rec.actor) delete data.tokens[k];
  save(stateDir, data);
}

export function revokeActorToken(stateDir: string, key: string): boolean {
  const data = load(stateDir);
  if (!data.tokens[key]) return false;
  delete data.tokens[key];
  save(stateDir, data);
  return true;
}

export function revokeAgentTokens(stateDir: string, agentId: string): number {
  const data = load(stateDir);
  const actor = `agent:${agentId}`;
  let n = 0;
  for (const [k, r] of Object.entries(data.tokens))
    if (r.actor === actor) {
      delete data.tokens[k];
      n++;
    }
  if (n) save(stateDir, data);
  try {
    removeActorTokenFile(stateDir, agentId);
  } catch {
    /* empty */
  }
  return n;
}

export function revokeAllActorTokens(stateDir: string): number {
  const data = load(stateDir);
  const now = new Date().toISOString();
  let n = 0;
  for (const r of Object.values(data.tokens))
    if (!r.revokedAt) {
      r.revokedAt = now;
      n++;
    }
  if (n) save(stateDir, data);
  return n;
}

export function revokedAgentIds(stateDir: string): Set<string> {
  const out = new Set<string>();
  for (const r of Object.values(load(stateDir).tokens))
    if (r.revokedAt && AGENT_ACTOR_RE.test(r.actor))
      out.add(r.actor.slice("agent:".length));
  return out;
}

export function agentTokenLive(stateDir: string, agentId: string): boolean {
  const actor = `agent:${agentId}`;
  return Object.values(load(stateDir).tokens).some(
    (r) => r.actor === actor && !r.revokedAt,
  );
}

export function lookupActorToken(
  stateDir: string,
  token: string,
): ActorTokenRecord | null {
  if (!isActorTokenShape(token)) return null;
  return load(stateDir).tokens[actorTokenKey(token)] ?? null;
}

export function agentSessionRoots(stateDir: string): number[] {
  const out = new Set<number>();
  for (const rec of Object.values(load(stateDir).tokens)) {
    const id = rec.session.id;
    if (!id || sessionState(stateDir, id) === "ended") continue;
    const pid = sessionPid(stateDir, id);
    if (pid) out.add(pid);
  }
  return [...out];
}

export function sessionPid(stateDir: string, id: string): number | null {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) return null;
  try {
    const rec = JSON.parse(
      fs.readFileSync(
        path.join(sessionPaths(stateDir).dir, `${id}.json`),
        "utf-8",
      ),
    ) as { pid?: unknown };
    return Number.isInteger(rec.pid) && (rec.pid as number) > 0
      ? (rec.pid as number)
      : null;
  } catch {
    return null;
  }
}

export function sessionRunning(stateDir: string, id: string): boolean {
  return sessionState(stateDir, id) === "running";
}

export function sessionState(
  stateDir: string,
  id: string,
): "running" | "ended" | "unknown" {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) return "ended";
  let text: string;
  try {
    text = fs.readFileSync(
      path.join(sessionPaths(stateDir).dir, `${id}.json`),
      "utf-8",
    );
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT" ? "ended" : "unknown";
  }
  try {
    const rec = JSON.parse(text) as { exited?: unknown };
    return rec.exited === true ? "ended" : "running";
  } catch {
    return "unknown";
  }
}

export function checkActorToken(
  stateDir: string,
  token: string,
): ActorTokenRecord | "revoked" | null {
  const rec = lookupActorToken(stateDir, token);
  if (!rec?.session.id) return null;
  const st = sessionState(stateDir, rec.session.id);
  if (st === "unknown") return null;
  if (st === "ended") {
    try {
      revokeActorToken(stateDir, actorTokenKey(token));
    } catch {
      /* empty */
    }
    return null;
  }
  return rec.revokedAt ? "revoked" : rec;
}

export function verifyActorToken(
  stateDir: string,
  token: string,
): ActorTokenRecord | null {
  const r = checkActorToken(stateDir, token);
  return r === "revoked" ? null : r;
}

export function isPersonCredentialEnv(
  name: string,
  value: string | undefined,
): boolean {
  if (name === PERSON_TOKEN_ENV || name === TEST_PERSON_ENV) return true;
  if (value === undefined) return false;
  const v = value.trim();
  if (v.includes(PERSON_PREFIX)) return true;
  return v
    .split(/[:;,\s]+/)
    .some((part) => path.basename(part.replace(/[/\\]+$/, "")) === SECRET_FILE);
}

export function installOfAgentEnv(env: NodeJS.ProcessEnv): string | undefined {
  const file = env[ACTOR_TOKEN_FILE_ENV]?.trim();
  return file ? path.resolve(file, "../../..") : undefined;
}

export function actorTokenDir(stateDir: string, agentId: string): string {
  return path.join(stateDir, "actor-token", agentId);
}

export function writeActorTokenFile(
  stateDir: string,
  agentId: string,
  token: string,
): string {
  if (!AGENT_ACTOR_RE.test(`agent:${agentId}`))
    throw new Error(`"${agentId}" is not an agent id`);
  const dir = actorTokenDir(stateDir, agentId);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
  const file = path.join(dir, "token");
  writeFileAtomic(file, token + "\n", { mode: 0o600, rebuildable: true });
  return file;
}

export function removeActorTokenFile(stateDir: string, agentId: string): void {
  if (!AGENT_ACTOR_RE.test(`agent:${agentId}`)) return;
  fs.rmSync(path.join(actorTokenDir(stateDir, agentId), "token"), {
    force: true,
  });
}

export function actorTokenOf(
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const file = env[ACTOR_TOKEN_FILE_ENV];
  if (file) {
    try {
      const t = fs.readFileSync(file, "utf8").trim();
      return t || undefined;
    } catch {
      return undefined;
    }
  }
  return env[ACTOR_TOKEN_ENV] || undefined;
}

export function isAgentTokenEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  return (
    env[ACTOR_TOKEN_FILE_ENV] !== undefined ||
    env[ACTOR_TOKEN_ENV] !== undefined
  );
}
