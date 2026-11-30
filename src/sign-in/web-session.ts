import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";
import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";
import { parseMachineName, parseSshUser } from "../shared/cli-command.js";
import { getStateDir } from "../shared/paths.js";
import { githubDisplayName } from "./web-owner.js";
import { writeFileAtomic } from "../shared/atomic-write.js";

export const LOGIN_CODE_TTL_MS = 5 * 60_000;
export const LOGIN_CODE_MAX_TTL_MS = 60 * 60_000;
export const LOGIN_CODE_MIN_TTL_MS = 30_000;
const LOGIN_CODE_SKEW_MS = 5_000;
const LOGIN_CONTEXT = "den-login-v1:";
const SESSION_CONTEXT = "den-session-v1:";
export const WEB_SESSIONS_FILE = "web-sessions.json";
export const SESSION_TOUCH_MS = 60_000;
const TOUCH_EVERY_MS = SESSION_TOUCH_MS;
const UA_MAX = 120;

export const SESSION_COOKIE_MAX_AGE_S = 400 * 86_400;

export function sessionCookieName(port: number): string {
  return `den_session_${port}`;
}


function mac(secret: Buffer, body: string): Buffer {
  return createHmac("sha256", secret)
    .update(LOGIN_CONTEXT + body)
    .digest();
}

export function mintLoginCode(
  secret: Buffer,
  now: number = Date.now(),
  ttlMs: number = LOGIN_CODE_TTL_MS,
): string {
  const nonce = randomBytes(16).toString("base64url");
  const body = `v1.${nonce}.${(now + ttlMs).toString(36)}`;
  return `${body}.${mac(secret, body).toString("base64url")}`;
}

export type LoginCodeCheck =
  | { ok: true; nonce: string; expiresAt: number }
  | { ok: false; reason: "malformed" | "bad_mac" | "expired" };

export function checkLoginCode(
  code: string,
  secret: Buffer,
  now: number = Date.now(),
): LoginCodeCheck {
  const m =
    /^(v1\.([A-Za-z0-9_-]{22})\.([0-9a-z]{1,11}))\.([A-Za-z0-9_-]{43})$/.exec(
      code,
    );
  if (!m) return { ok: false, reason: "malformed" };
  const given = Buffer.from(m[4], "base64url");
  const want = mac(secret, m[1]);
  if (given.length !== want.length || !timingSafeEqual(given, want))
    return { ok: false, reason: "bad_mac" };
  const expiresAt = parseInt(m[3], 36);
  if (
    !Number.isFinite(expiresAt) ||
    now >= expiresAt ||
    expiresAt - now > LOGIN_CODE_MAX_TTL_MS + LOGIN_CODE_SKEW_MS
  )
    return { ok: false, reason: "expired" };
  return { ok: true, nonce: m[2], expiresAt };
}

export function loginCodeNonce(code: string): string | null {
  const m = /^v1\.([A-Za-z0-9_-]{22})\.[0-9a-z]{1,11}\.[A-Za-z0-9_-]{43}$/.exec(
    code,
  );
  return m ? m[1] : null;
}

export function safeNext(raw: string | null | undefined): string {
  const v = String(raw ?? "");
  const control = [...v].some((c) => c.charCodeAt(0) < 0x20 || c === "\x7f");
  if (!v.startsWith("/") || v.startsWith("//") || v.includes("\\") || control)
    return "/";
  let u: URL;
  try {
    u = new URL(v, "http://den.invalid");
  } catch {
    return "/";
  }
  if (u.origin !== "http://den.invalid") return "/";
  if (u.pathname === "/auth") return "/";
  return `${u.pathname}${u.search}${u.hash}`;
}

export function loginLink(origin: string, code: string, next = "/"): string {
  const n = safeNext(next);
  return (
    `${origin.replace(/\/+$/, "")}/auth?c=${encodeURIComponent(code)}` +
    (n === "/" ? "" : `&next=${encodeURIComponent(n)}`)
  );
}

export function localhostOrigin(port: number): string {
  // eslint-disable-next-line no-restricted-syntax -- a browser's origin (cookies are per name), not dialled by Den
  return `http://localhost:${port}`;
}

export function parseOrigin(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (u.username || u.password || u.search || u.hash) return null;
  if (u.pathname && u.pathname !== "/") return null;
  return u.origin;
}


export interface WebAuthConfig {
  allowPlainHttpRemote: boolean;
  ignored: string[];
  plainHttpInDistribution?: string;
  githubClientId?: string;
  edgeUnattested: EdgeUnattested;
  edgeUnattestedInDistribution?: string;
  bridgeListen: "auto" | "off";
  bridgeProbeSeconds: number;
  ownerNameTimeoutSeconds: number;
  readyProbeSeconds: number;
  startWaitSeconds: number;
  toolsProbeSeconds: number;
  pairRequestsPerMinute: number;
  approveAttempts: number;
  approveWindowSeconds: number;
  machineName?: string;
  sshUser?: string;
  ownerGithub?: string;
  ownerGithubName?: string;
  allowedGithubOrg?: string;
  allowedGithubOrgFile?: string;
  loginLinkTtlMs: number;
  testInstall: boolean;
  testInstallInUser?: true;
  fixturePerson?: FixturePersonName;
  fixturePersonIgnored?: { file: string; why: string };
  fixtureSessionMinutes: number;
  agentView: boolean;
  agentViewMinutes: number;
  sessionsLockWaitMs: number;
}

export const AGENT_VIEW_MINUTES = 10;
export const AGENT_VIEW_RANGE = { min: 1, max: 60 } as const;

export const FIXTURE_SESSION_MINUTES = 60;
export const FIXTURE_SESSION_RANGE = { min: 1, max: 24 * 60 } as const;

export interface FixturePersonName {
  name: string;
  login: string;
}

export const FIXTURE_PERSON_NAME_MAX = 64;

export function parseFixturePerson(
  v: unknown,
): { person: FixturePersonName } | { why: string } | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "object" || Array.isArray(v))
    return { why: "must be a map with name and login" };
  const o = v as Record<string, unknown>;
  const name = typeof o.name === "string" ? o.name.trim() : "";
  const login = typeof o.login === "string" ? o.login.trim() : "";
  if (!name) return { why: "needs a name" };
  if (name.length > FIXTURE_PERSON_NAME_MAX)
    return {
      why: `name must be at most ${FIXTURE_PERSON_NAME_MAX} characters`,
    };
  if (
    name.includes("@") ||
    [...name].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f)
  )
    return { why: "name must be one line, with no @" };
  if (!login) return { why: "needs a login" };
  if (!GITHUB_NAME.test(login))
    return { why: "login must be letters, digits and dashes, at most 39" };
  return { person: { name, login } };
}

const GITHUB_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

export function parseGithubName(
  v: unknown,
  key: string,
  file: string,
): string | undefined {
  if (v === undefined || v === null) return undefined;
  const s = typeof v === "string" ? v.trim().replace(/^@/, "") : "";
  if (s === "" && typeof v === "string") return undefined;
  if (!GITHUB_NAME.test(s))
    throw new Error(
      `${key} (${file}) must be a GitHub name (letters, digits and dashes), got ${JSON.stringify(v)}`,
    );
  return s;
}

export function parseLoginLinkTtl(
  v: unknown,
  file: string,
): number | undefined {
  if (v === undefined || v === null) return undefined;
  const m =
    typeof v === "number"
      ? [String(v), String(v), "s"]
      : typeof v === "string"
        ? /^\s*(\d+)\s*(s|m|h)?\s*$/i.exec(v)
        : null;
  const ms = m
    ? Number(m[1]) *
      ({ s: 1000, m: 60_000, h: 3_600_000 } as Record<string, number>)[
        (m[2] ?? "s").toLowerCase()
      ]
    : NaN;
  if (
    !Number.isFinite(ms) ||
    ms < LOGIN_CODE_MIN_TTL_MS ||
    ms > LOGIN_CODE_MAX_TTL_MS
  )
    throw new Error(
      `web.login_link_ttl (${file}) must be a time between 30s and 60m (such as 5m), got ${JSON.stringify(v)}`,
    );
  return ms;
}

export type EdgeUnattested = "local" | "signin";

function readYaml(file: string): Record<string, unknown> {
  try {
    const v = yaml.parse(fs.readFileSync(file, "utf-8")) as unknown;
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw err;
  }
}

function webBlock(doc: Record<string, unknown>, file: string) {
  const w = doc.web;
  if (w === undefined || w === null) return {};
  if (typeof w !== "object" || Array.isArray(w))
    throw new Error(`web must be a map in ${file}`);
  return w as Record<string, unknown>;
}

function ignoredSessionKeys(
  w: Record<string, unknown>,
  file: string,
): string[] {
  const s = w.session;
  if (s === undefined) return [];
  if (s === null || typeof s !== "object" || Array.isArray(s))
    return [`web.session (${file})`];
  const keys = Object.keys(s);
  return keys.length
    ? keys.map((k) => `web.session.${k} (${file})`)
    : [`web.session (${file})`];
}

export function fixturePersonOffInstallWarning(
  cfg: WebAuthConfig,
): string | null {
  return cfg.fixturePerson && !cfg.testInstall
    ? "web.fixture_person is set, but this install isn't marked " +
        "web.test_install: true, so it does nothing here. Remove it, or " +
        "mark the test install by hand."
    : null;
}

export function ignoredConfigWarning(cfg: WebAuthConfig): string | null {
  const lines: string[] = [];
  if (cfg.ignored.length)
    lines.push(
      `${cfg.ignored.join(", ")}: ignored. A browser session never expires; ` +
        "it ends at sign-out or `web logout`. Remove the key to silence this.",
    );
  if (cfg.edgeUnattestedInDistribution)
    lines.push(
      `web.edge_unattested (${cfg.edgeUnattestedInDistribution}): ignored. ` +
        "It is a choice for one machine, read only from config/local/user.yml; " +
        "move it there on the machine that needs it, and remove it here.",
    );
  if (cfg.testInstallInUser)
    lines.push(
      "web.test_install (config/local/user.yml): ignored. A test install is marked " +
        "by hand in the distribution config only; remove it here.",
    );
  if (cfg.fixturePersonIgnored)
    lines.push(
      `web.fixture_person (${cfg.fixturePersonIgnored.file}): ignored, ` +
        `${cfg.fixturePersonIgnored.why}. It is set by hand in the distribution ` +
        "config only, next to web.test_install.",
    );
  if (cfg.plainHttpInDistribution)
    lines.push(
      `web.allow_plain_http_remote (${cfg.plainHttpInDistribution}): ignored. ` +
        "It is a choice for one machine, read only from config/local/user.yml; " +
        "move it there on the machine that needs it, and remove it here.",
    );
  return lines.length ? lines.join("\n  ") : null;
}

export function readWebAuthConfig(
  root: string,
  configFile = path.join("config", "den.yml"),
): WebAuthConfig {
  const teamFile = path.join(root, configFile);
  const userFile = path.join(root, "config", "local", "user.yml");
  const team = webBlock(readYaml(teamFile), configFile);
  const user = webBlock(readYaml(userFile), "config/local/user.yml");
  const ignored = [
    ...ignoredSessionKeys(team, configFile),
    ...ignoredSessionKeys(user, "config/local/user.yml"),
  ];
  const plain = user.allow_plain_http_remote;
  if (plain !== undefined && typeof plain !== "boolean")
    throw new Error(
      `web.allow_plain_http_remote must be true or false, got ${JSON.stringify(plain)}`,
    );
  const unattested = user.edge_unattested;
  if (
    unattested !== undefined &&
    unattested !== "local" &&
    unattested !== "signin"
  )
    throw new Error(
      `web.edge_unattested must be local or signin, got ${JSON.stringify(unattested)}`,
    );
  const bridge = user.bridge_listen ?? team.bridge_listen;
  if (bridge !== undefined && bridge !== "auto" && bridge !== "off")
    throw new Error(
      `web.bridge_listen must be auto or off, got ${JSON.stringify(bridge)}`,
    );
  const probe = user.bridge_probe_seconds ?? team.bridge_probe_seconds;
  if (
    probe !== undefined &&
    (typeof probe !== "number" || !Number.isFinite(probe) || probe <= 0)
  )
    throw new Error(
      `web.bridge_probe_seconds must be a number of seconds above 0, got ${JSON.stringify(probe)}`,
    );
  const nameWait =
    user.owner_name_timeout_seconds ?? team.owner_name_timeout_seconds;
  if (
    nameWait !== undefined &&
    (typeof nameWait !== "number" ||
      !Number.isFinite(nameWait) ||
      nameWait <= 0)
  )
    throw new Error(
      `web.owner_name_timeout_seconds must be a number of seconds above 0, got ${JSON.stringify(nameWait)}`,
    );
  const readyProbe = waitSeconds(user, team, "ready_probe_seconds");
  const startWait = waitSeconds(user, team, "start_wait_seconds");
  const toolsProbe = waitSeconds(user, team, "tools_probe_seconds");
  const pairLimits = Object.fromEntries(
    Object.entries(PAIR_LIMITS).map(([k, l]) => {
      const v = user[k] ?? team[k];
      if (v === undefined || v === null) return [k, l.dflt];
      if (
        typeof v !== "number" ||
        !Number.isFinite(v) ||
        (l.int && !Number.isInteger(v)) ||
        v < l.min ||
        v > l.max
      )
        throw new Error(
          `web.${k} must be a ${l.int ? "whole number" : "number"} from ${l.min} to ${l.max}, got ${JSON.stringify(v)}`,
        );
      return [k, v];
    }),
  ) as Record<keyof typeof PAIR_LIMITS, number>;
  const clientId =
    clientIdOf(user, "config/local/user.yml") ?? clientIdOf(team, configFile);
  const machineName = parseMachineName(user.machine_name);
  const sshUser =
    user.ssh_user !== undefined
      ? parseSshUser(user.ssh_user)
      : parseSshUser(team.ssh_user);
  const ownerGithub = parseGithubName(
    user.owner_github,
    "web.owner_github",
    "config/local/user.yml",
  );
  const ownerGithubName = githubDisplayName(user.owner_github_name);
  const userOrg = parseGithubName(
    user.allowed_github_org,
    "web.allowed_github_org",
    "config/local/user.yml",
  );
  const teamOrg = parseGithubName(
    team.allowed_github_org,
    "web.allowed_github_org",
    configFile,
  );
  const allowedGithubOrg = userOrg ?? teamOrg;
  const ttl =
    parseLoginLinkTtl(user.login_link_ttl, "config/local/user.yml") ??
    parseLoginLinkTtl(team.login_link_ttl, configFile);
  const testMark = team.test_install;
  if (
    testMark !== undefined &&
    testMark !== null &&
    typeof testMark !== "boolean"
  )
    throw new Error(
      `web.test_install (${configFile}) must be true or false, got ${JSON.stringify(testMark)}`,
    );
  const fxMin = user.fixture_session_minutes ?? team.fixture_session_minutes;
  if (
    fxMin !== undefined &&
    fxMin !== null &&
    (typeof fxMin !== "number" ||
      !Number.isInteger(fxMin) ||
      fxMin < FIXTURE_SESSION_RANGE.min ||
      fxMin > FIXTURE_SESSION_RANGE.max)
  )
    throw new Error(
      `web.fixture_session_minutes must be a whole number of minutes from ${FIXTURE_SESSION_RANGE.min} to ${FIXTURE_SESSION_RANGE.max}, got ${JSON.stringify(fxMin)}`,
    );
  const av = user.agent_view ?? team.agent_view;
  if (av !== undefined && av !== null && typeof av !== "boolean")
    throw new Error(
      `web.agent_view must be true or false, got ${JSON.stringify(av)}`,
    );
  const avMin = user.agent_view_minutes ?? team.agent_view_minutes;
  if (
    avMin !== undefined &&
    avMin !== null &&
    (typeof avMin !== "number" ||
      !Number.isInteger(avMin) ||
      avMin < AGENT_VIEW_RANGE.min ||
      avMin > AGENT_VIEW_RANGE.max)
  )
    throw new Error(
      `web.agent_view_minutes must be a whole number of minutes from ${AGENT_VIEW_RANGE.min} to ${AGENT_VIEW_RANGE.max}, got ${JSON.stringify(avMin)}`,
    );
  const lockWait = user.sessions_lock_wait_ms ?? team.sessions_lock_wait_ms;
  if (
    lockWait !== undefined &&
    lockWait !== null &&
    (typeof lockWait !== "number" ||
      !Number.isInteger(lockWait) ||
      lockWait < SESSIONS_LOCK_WAIT_RANGE.min ||
      lockWait > SESSIONS_LOCK_WAIT_RANGE.max)
  )
    throw new Error(
      `web.sessions_lock_wait_ms must be a whole number of milliseconds from ${SESSIONS_LOCK_WAIT_RANGE.min} to ${SESSIONS_LOCK_WAIT_RANGE.max}, got ${JSON.stringify(lockWait)}`,
    );
  const fxUser = parseFixturePerson(user.fixture_person);
  const fxTeam = parseFixturePerson(team.fixture_person);
  const fixturePersonIgnored = fxUser
    ? {
        file: "config/local/user.yml",
        why: "a test install's settings are not read from this file",
      }
    : fxTeam && "why" in fxTeam
      ? { file: configFile, why: fxTeam.why }
      : undefined;
  return {
    testInstall: testMark === true,
    ...(fxTeam && "person" in fxTeam ? { fixturePerson: fxTeam.person } : {}),
    ...(fixturePersonIgnored ? { fixturePersonIgnored } : {}),
    agentView: av !== false,
    agentViewMinutes: typeof avMin === "number" ? avMin : AGENT_VIEW_MINUTES,
    sessionsLockWaitMs:
      typeof lockWait === "number" ? lockWait : SESSIONS_LOCK_WAIT_MS,
    fixtureSessionMinutes:
      typeof fxMin === "number" ? fxMin : FIXTURE_SESSION_MINUTES,
    ...(user.test_install !== undefined
      ? { testInstallInUser: true as const }
      : {}),
    ...(ownerGithub ? { ownerGithub } : {}),
    ...(ownerGithub && ownerGithubName ? { ownerGithubName } : {}),
    ...(allowedGithubOrg
      ? {
          allowedGithubOrg,
          allowedGithubOrgFile: userOrg ? "config/local/user.yml" : configFile,
        }
      : {}),
    loginLinkTtlMs: ttl ?? LOGIN_CODE_TTL_MS,
    ...(machineName ? { machineName } : {}),
    ...(sshUser !== undefined ? { sshUser } : {}),
    allowPlainHttpRemote: plain === true,
    ignored,
    edgeUnattested: unattested ?? "signin",
    bridgeListen: bridge ?? "auto",
    bridgeProbeSeconds: probe ?? 10,
    ownerNameTimeoutSeconds: nameWait ?? 10,
    readyProbeSeconds: readyProbe ?? WEB_READY_PROBE_SECONDS,
    startWaitSeconds: startWait ?? WEB_START_WAIT_SECONDS,
    toolsProbeSeconds: toolsProbe ?? WEB_TOOLS_PROBE_SECONDS,
    pairRequestsPerMinute: pairLimits.pair_requests_per_minute,
    approveAttempts: pairLimits.approve_attempts,
    approveWindowSeconds: pairLimits.approve_window_seconds,
    ...(clientId !== undefined ? { githubClientId: clientId } : {}),
    ...(team.allow_plain_http_remote !== undefined
      ? { plainHttpInDistribution: configFile }
      : {}),
    ...(team.edge_unattested !== undefined
      ? { edgeUnattestedInDistribution: configFile }
      : {}),
  };
}

export const PAIR_LIMITS = {
  pair_requests_per_minute: { min: 1, max: 10_000, int: true, dflt: 30 },
  approve_attempts: { min: 1, max: 1000, int: true, dflt: 10 },
  approve_window_seconds: { min: 1, max: 3600, int: false, dflt: 30 },
} as const;

export const WEB_READY_PROBE_SECONDS = 10;
export const WEB_START_WAIT_SECONDS = 120;
export const WEB_TOOLS_PROBE_SECONDS = 30;
export const WEB_WAIT_RANGE = { min: 1, max: 3600 } as const;

function waitSeconds(
  user: Record<string, unknown>,
  team: Record<string, unknown>,
  key: "ready_probe_seconds" | "start_wait_seconds" | "tools_probe_seconds",
): number | undefined {
  const v = user[key] ?? team[key];
  if (v === undefined || v === null) return undefined;
  if (
    typeof v !== "number" ||
    !Number.isFinite(v) ||
    v < WEB_WAIT_RANGE.min ||
    v > WEB_WAIT_RANGE.max
  )
    throw new Error(
      `web.${key} must be a number of seconds from ${WEB_WAIT_RANGE.min} to ${WEB_WAIT_RANGE.max}, got ${JSON.stringify(v)}`,
    );
  return v;
}

function clientIdOf(
  w: Record<string, unknown>,
  file: string,
): string | undefined {
  const v = w.github_client_id;
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "string" || !/^[A-Za-z0-9._-]{0,64}$/.test(v.trim()))
    throw new Error(
      `web.github_client_id (${file}) must be a GitHub App client id (letters, digits, dots, dashes), got ${JSON.stringify(v)}`,
    );
  return v.trim();
}


export const APPROVE_KEY_HEADER = "x-den-approve-key";
export const APPROVE_KEY_FRAGMENT = "ak";

export function approveKeyHash(key: string): string {
  return createHash("sha256").update(`den-approve-v1:${key}`).digest("hex");
}

export function approveKeyMatches(
  storedHash: string | undefined,
  given: string | undefined | null,
): boolean {
  if (!storedHash || !given || !/^[A-Za-z0-9_-]{43}$/.test(given)) return false;
  const a = Buffer.from(approveKeyHash(given), "hex");
  const b = Buffer.from(storedHash, "hex");
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

export function withApproveKey(next: string, key: string): string {
  return `${next.split("#")[0]}#${APPROVE_KEY_FRAGMENT}=${key}`;
}


export type SessionVia =
  | "github"
  | "link"
  | "code"
  | "claim"
  | "fixture"
  | "agent-view";

export interface SessionRecord {
  createdAt: number;
  lastSeenAt: number;
  userAgent: string;
  csrf: string;
  host: string;
  reach?: "loopback" | "edge" | "lan";
  secure?: true;
  via?: SessionVia;
  agent?: string;
  agentWorkspace?: string;
  fixtureKey?: string;
  testOperator?: true;
  client?: string;
  login?: string;
  name?: string;
  welcome?: true;
  approveKeyHash?: string;
}

interface StoreFile {
  v: 1;
  sessions: Record<string, SessionRecord>;
  usedCodes: Record<string, number>;
}

export interface SessionView extends SessionRecord {
  key: string;
}

export function webSessionsPath(stateDir: string = getStateDir()): string {
  return path.join(stateDir, WEB_SESSIONS_FILE);
}

const empty = (): StoreFile => ({ v: 1, sessions: {}, usedCodes: {} });

export type SessionStoreProblem = "unreadable" | "moved-aside";

export class SessionStoreUnreadable extends Error {
  constructor(readonly code: string) {
    super(`Couldn't read the sign-ins just now (${code}); try again`);
    this.name = "SessionStoreUnreadable";
  }
}

export const WEB_SESSIONS_LOCK = "web-sessions.lock";

export const SESSIONS_LOCK_WAIT_MS = 2000;
export const SESSIONS_LOCK_WAIT_RANGE = { min: 0, max: 30_000 } as const;

export class WebSessionsBusy extends Error {
  constructor(readonly holder: number) {
    super(
      `the sign-ins file is in use by another process${holder ? ` (pid ${holder})` : ""}; nothing was changed. Try again.`,
    );
    this.name = "WebSessionsBusy";
  }
}

const LOCK_UNREAD_STALE_MS = 5_000;
const LOCK_POLL_MS = 10;

function pidRuns(pid: number): boolean {
  if (!(Number.isInteger(pid) && pid > 0)) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

function lockPid(text: string): number {
  return Number(text.trim().split(/\s+/)[0]) || 0;
}

export function lockUnlinkIfUnchanged(
  file: string,
  seen: fs.Stats,
  seenText?: string,
): boolean {
  try {
    const now = fs.statSync(file);
    if (now.ino !== seen.ino || now.mtimeMs !== seen.mtimeMs) return false;
    if (seenText !== undefined && fs.readFileSync(file, "utf-8") !== seenText)
      return false;
    fs.unlinkSync(file);
    return true;
  } catch {
    return false;
  }
}

function lockHolder(file: string): {
  free: boolean;
  holder: number;
  seen?: fs.Stats;
  seenText?: string;
} {
  let seen: fs.Stats;
  try {
    seen = fs.statSync(file);
  } catch {
    return { free: true, holder: 0 };
  }
  let holder = 0;
  let seenText = "";
  try {
    seenText = fs.readFileSync(file, "utf-8");
    holder = lockPid(seenText);
  } catch {
    return { free: true, holder: 0 };
  }
  const live = holder !== 0 && holder !== process.pid && pidRuns(holder);
  const young =
    holder === 0 && Date.now() - seen.mtimeMs <= LOCK_UNREAD_STALE_MS;
  return { free: !live && !young, holder, seen, seenText };
}

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

const notRecord = (x: unknown): boolean =>
  x !== undefined && !(x && typeof x === "object" && !Array.isArray(x));

export class WebSessionStore {
  private cache: { key: string; data: StoreFile } | null = null;
  private readonly stateDir: () => string;
  private readonly secret: () => Buffer | null;
  private readonly now: () => number;

  private unreadable: string | null = null;
  private readonly onProblem?: (msg: string, kind: SessionStoreProblem) => void;
  private readonly lockWaitMs: () => number;

  constructor(opts: {
    stateDir?: () => string;
    secret: () => Buffer | null;
    now?: () => number;
    onProblem?: (msg: string, kind: SessionStoreProblem) => void;
    lockWaitMs?: () => number;
  }) {
    this.stateDir = opts.stateDir ?? getStateDir;
    this.secret = opts.secret;
    this.now = opts.now ?? Date.now;
    this.onProblem = opts.onProblem;
    this.lockWaitMs = opts.lockWaitMs ?? (() => SESSIONS_LOCK_WAIT_MS);
  }

  private problem(msg: string, kind: SessionStoreProblem): void {
    try {
      this.onProblem?.(msg, kind);
    } catch {
      /* empty */
    }
  }

  private file(): string {
    return webSessionsPath(this.stateDir());
  }

  private static textKey(text: string): string {
    return createHash("sha256").update(text).digest("hex");
  }

  private failedRead(code: string): StoreFile {
    if (this.unreadable !== code)
      this.problem(
        `sign-ins file couldn't be read (${code}); sign-in waits until it can`,
        "unreadable",
      );
    this.unreadable = code;
    return empty();
  }

  private load(): StoreFile {
    try {
      fs.statSync(this.file());
    } catch (e) {
      const code = String((e as NodeJS.ErrnoException).code ?? "stat failed");
      if (code !== "ENOENT") return this.failedRead(code);
      this.unreadable = null;
      return empty();
    }
    let text: string;
    try {
      text = fs.readFileSync(this.file(), "utf-8");
    } catch (e) {
      return this.failedRead(
        String((e as NodeJS.ErrnoException).code ?? "read failed"),
      );
    }
    this.unreadable = null;
    const key = WebSessionStore.textKey(text);
    if (this.cache?.key === key) return this.cache.data;
    let raw: Partial<StoreFile> | null = null;
    try {
      const parsed: unknown = JSON.parse(text);
      if (
        parsed &&
        typeof parsed === "object" &&
        !Array.isArray(parsed) &&
        !("v" in parsed && (parsed as { v: unknown }).v !== 1) &&
        !notRecord((parsed as { sessions?: unknown }).sessions) &&
        !notRecord((parsed as { usedCodes?: unknown }).usedCodes)
      )
        raw = parsed as Partial<StoreFile>;
    } catch {
      /* empty */
    }
    if (raw === null) {
      const aside = `${this.file()}.bad-${this.now()}`;
      try {
        fs.renameSync(this.file(), aside);
      } catch (e) {
        const code = String(
          (e as NodeJS.ErrnoException).code ?? "rename failed",
        );
        this.unreadable = code;
        this.problem(
          `sign-ins file is not valid and couldn't be moved aside (${code})`,
          "unreadable",
        );
        return empty();
      }
      this.problem(
        `sign-ins file was not valid; moved aside to ${path.basename(aside)}`,
        "moved-aside",
      );
      this.cache = null;
      return empty();
    }
    const data: StoreFile = {
      v: 1,
      sessions:
        raw.sessions && typeof raw.sessions === "object" ? raw.sessions : {},
      usedCodes:
        raw.usedCodes && typeof raw.usedCodes === "object" ? raw.usedCodes : {},
    };
    this.cache = { key, data };
    return data;
  }

  private save(data: StoreFile): void {
    if (this.unreadable !== null)
      throw new SessionStoreUnreadable(this.unreadable);
    const dir = this.stateDir();
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = this.file();
    const text = `${JSON.stringify(data)}\n`;
    writeFileAtomic(file, text, { mode: 0o600 });
    this.cache = { key: WebSessionStore.textKey(text), data };
  }

  private write<R>(
    change: (data: StoreFile) => { save: boolean; value: R },
    waitMs = this.waitMs(),
  ): R {
    let release: () => void;
    try {
      release = this.lock(waitMs);
    } catch (e) {
      const code =
        e instanceof WebSessionsBusy
          ? "EBUSY"
          : String((e as NodeJS.ErrnoException).code ?? "lock failed");
      if (code !== "EBUSY") this.failedRead(code);
      throw new SessionStoreUnreadable(code);
    }
    try {
      this.cache = null;
      const data = structuredClone(this.load());
      if (this.unreadable !== null)
        throw new SessionStoreUnreadable(this.unreadable);
      const r = change(data);
      if (r.save) this.save(data);
      return r.value;
    } finally {
      release();
    }
  }

  private waitMs(): number {
    let ms: number;
    try {
      ms = this.lockWaitMs();
    } catch {
      return SESSIONS_LOCK_WAIT_MS;
    }
    if (!Number.isFinite(ms)) return SESSIONS_LOCK_WAIT_MS;
    return Math.min(
      SESSIONS_LOCK_WAIT_RANGE.max,
      Math.max(SESSIONS_LOCK_WAIT_RANGE.min, ms),
    );
  }

  async whenFree(waitMs: number): Promise<boolean> {
    const file = path.join(this.stateDir(), WEB_SESSIONS_LOCK);
    const until = Date.now() + Math.max(0, waitMs);
    for (;;) {
      if (lockHolder(file).free) return true;
      if (Date.now() >= until) return false;
      await new Promise((r) =>
        setTimeout(r, Math.min(LOCK_POLL_MS, Math.max(1, until - Date.now()))),
      );
    }
  }

  lock(waitMs = 0): () => void {
    const dir = this.stateDir();
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = path.join(dir, WEB_SESSIONS_LOCK);
    const until = Date.now() + waitMs;
    let tookOver = false;
    for (;;) {
      try {
        const fd = fs.openSync(file, "wx", 0o600);
        const mine = `${process.pid} ${randomBytes(8).toString("hex")}\n`;
        try {
          fs.writeSync(fd, mine);
        } finally {
          fs.closeSync(fd);
        }
        return () => {
          try {
            if (fs.readFileSync(file, "utf-8") === mine) fs.unlinkSync(file);
          } catch {
            /* empty */
          }
        };
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      }
      const h = lockHolder(file);
      if (!h.free || tookOver) {
        if (Date.now() >= until) throw new WebSessionsBusy(h.holder);
        sleepSync(Math.min(LOCK_POLL_MS, Math.max(1, until - Date.now())));
        tookOver = false;
        continue;
      }
      tookOver = true;
      if (h.seen) lockUnlinkIfUnchanged(file, h.seen, h.seenText);
    }
  }

  private keyOf(id: string): string | null {
    const secret = this.secret();
    if (!secret) return null;
    return createHmac("sha256", secret)
      .update(SESSION_CONTEXT + id)
      .digest("hex");
  }

  private prune(data: StoreFile, now: number): boolean {
    let changed = false;
    for (const [k, exp] of Object.entries(data.usedCodes))
      if (exp <= now) {
        delete data.usedCodes[k];
        changed = true;
      }
    return changed;
  }

  consumeCode(nonce: string, expiresAt: number): boolean {
    const now = this.now();
    const h = createHash("sha256").update(nonce).digest("hex");
    return this.write((data) => {
      this.prune(data, now);
      if (data.usedCodes[h] !== undefined) return { save: false, value: false };
      data.usedCodes[h] = expiresAt;
      return { save: true, value: true };
    });
  }

  create(meta: {
    userAgent?: string;
    host?: string;
    reach?: "loopback" | "edge" | "lan";
    secure?: boolean;
    via?: SessionVia;
    fixtureKey?: string;
    agent?: string;
    agentWorkspace?: string;
    client?: string;
    login?: string;
    name?: string;
  }): {
    id: string;
    session: SessionView;
    approveKey: string;
  } {
    const id = randomBytes(32).toString("base64url");
    const approveKey = randomBytes(32).toString("base64url");
    const key = this.keyOf(id);
    if (!key) throw new Error("web.secret is missing: no session can be made");
    const now = this.now();
    const rec: SessionRecord = {
      createdAt: now,
      lastSeenAt: now,
      userAgent: String(meta.userAgent ?? "").slice(0, UA_MAX),
      csrf: randomBytes(32).toString("base64url"),
      host: String(meta.host ?? "")
        .toLowerCase()
        .slice(0, 255),
      ...(meta.reach ? { reach: meta.reach } : {}),
      ...(meta.secure ? { secure: true as const } : {}),
      ...(meta.via ? { via: meta.via } : {}),
      ...(meta.fixtureKey ? { fixtureKey: meta.fixtureKey } : {}),
      ...(meta.via === "agent-view" && meta.agent
        ? {
            agent: String(meta.agent).slice(0, 80),
            agentWorkspace: String(meta.agentWorkspace ?? "").slice(0, 64),
          }
        : {}),
      ...(meta.client ? { client: String(meta.client).slice(0, 64) } : {}),
      ...(meta.login ? { login: String(meta.login).slice(0, 64) } : {}),
      ...(meta.login && githubDisplayName(meta.name)
        ? { name: githubDisplayName(meta.name) }
        : {}),
      welcome: true,
      approveKeyHash: approveKeyHash(approveKey),
    };
    this.write((data) => {
      this.prune(data, now);
      data.sessions[key] = rec;
      return { save: true, value: null };
    });
    return { id, session: { key, ...rec }, approveKey };
  }

  lookup(id: string | undefined | null): SessionView | null {
    if (!id || !/^[A-Za-z0-9_-]{43}$/.test(id)) return null;
    const key = this.keyOf(id);
    if (!key) return null;
    const data = this.load();
    const rec = data.sessions[key];
    if (!rec) return null;
    const now = this.now();
    if (now - rec.lastSeenAt >= TOUCH_EVERY_MS) {
      this.tryWrite((d) => {
        if (!d.sessions[key]) return false;
        d.sessions[key] = { ...d.sessions[key], lastSeenAt: now };
        return true;
      });
      return { key, ...rec, lastSeenAt: now };
    }
    return { key, ...rec };
  }

  private tryWrite(change: (data: StoreFile) => boolean): void {
    try {
      this.write((d) => ({ save: change(d), value: null }), 0);
    } catch {
      /* empty */
    }
  }

  takeWelcome(key: string): boolean {
    if (!this.load().sessions[key]?.welcome) return false;
    this.tryWrite((d) => {
      if (!d.sessions[key]?.welcome) return false;
      delete d.sessions[key].welcome;
      return true;
    });
    return true;
  }

  markTestOperator(key: string): boolean {
    return this.write((d) => {
      if (!d.sessions[key]) return { save: false, value: false };
      d.sessions[key].testOperator = true;
      return { save: true, value: true };
    });
  }

  list(): SessionView[] {
    return Object.entries(this.load().sessions)
      .map(([key, r]) => ({ key, ...r }))
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  end(key: string): boolean {
    return this.write((d) => {
      if (!d.sessions[key]) return { save: false, value: false };
      delete d.sessions[key];
      return { save: true, value: true };
    });
  }

  endWhere(which: (s: SessionView) => boolean): string[] {
    return this.write((d) => {
      const keys = Object.entries(d.sessions)
        .filter(([key, r]) => which({ key, ...r }))
        .map(([key]) => key);
      for (const k of keys) delete d.sessions[k];
      return { save: keys.length > 0, value: keys };
    });
  }

  endByPrefix(prefix: string): SessionView {
    const p = prefix.trim().toLowerCase();
    if (!/^[0-9a-f]{4,64}$/.test(p))
      throw new Error(
        `"${prefix}" is not a session id prefix (4 or more hex characters, as \`web sessions\` lists them)`,
      );
    const hits = this.list().filter((s) => s.key.startsWith(p));
    if (hits.length === 0)
      throw new Error(`No browser session starts with ${p}`);
    if (hits.length > 1)
      throw new Error(
        `${hits.length} browser sessions start with ${p}; give more of the id`,
      );
    this.end(hits[0].key);
    return hits[0];
  }

  endAll(): number {
    return this.write((d) => {
      const n = Object.keys(d.sessions).length;
      d.sessions = {};
      return { save: true, value: n };
    });
  }
}

export function sessionIdPrefix(key: string): string {
  return key.slice(0, 8);
}

export function deviceName(userAgent: string | undefined): string {
  const ua = String(userAgent ?? "");
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Firefox\//.test(ua)
      ? "Firefox"
      : /(Chrome|CriOS)\//.test(ua)
        ? "Chrome"
        : /Safari\//.test(ua)
          ? "Safari"
          : /curl\//.test(ua)
            ? "curl"
            : null;
  const os = /iPhone|iPad|iPod/.test(ua)
    ? "iOS"
    : /Android/.test(ua)
      ? "Android"
      : /Mac OS X|Macintosh/.test(ua)
        ? "macOS"
        : /Windows/.test(ua)
          ? "Windows"
          : /CrOS/.test(ua)
            ? "ChromeOS"
            : /Linux/.test(ua)
              ? "Linux"
              : null;
  if (browser && os) return `${browser} on ${os}`;
  return browser ?? (os ? `A browser on ${os}` : "Unknown browser");
}
