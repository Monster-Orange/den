import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { keepHubCompanyName } from "../projects/org.js";
import { moveAgentsNotCovered } from "./hub-agent-grant.js";
import { moveAgentHubTokens } from "./hub-agent-tokens.js";
import {
  bindHub,
  decideHubBinding,
  dropUnrevoked,
  hubOrigin,
  moveHubBinding,
  readHubBinding,
  readUnrevoked,
  recordUnrevoked,
  unrevokedToken,
  type ArchivedHub,
  type HubNow,
} from "./hub-binding.js";
import { forgetHubToken, hubCall, type HubConfig } from "./hub.js";
import type {
  Notification,
  NotificationStore,
} from "../notifications/notifications.js";
import type { WorkspacesFile } from "../shared/types/index.js";
import { pickNote } from "./hub-link-all-routes.js";
import { clearHubSwitch, readHubSwitch } from "./hub-switch.js";

export interface HubChangeDeps {
  stateDir: () => string;
  now?: () => Date;
  readWorkspaces: () => WorkspacesFile;
  writeWorkspaces: (f: WorkspacesFile, by: string) => void;
  bell: () => Pick<NotificationStore, "remove" | "add">;
  stopLoops: () => Promise<void>;
  audit: (detail: string) => void;
  readToken: (cfg: HubConfig) => Promise<string | null>;
  revoke: (url: string, token: string) => Promise<boolean>;
  forget: (cfg: HubConfig) => Promise<void>;
  owns: (cfg: HubConfig) => boolean;
  config: () => HubConfig | null;
  readUser: () => Record<string, unknown>;
  writeUser: (u: Record<string, unknown>) => void;
}

export const HUB_CHANGE_PICK_LINK = "/settings#agents.hub";

const HUB_KEYS = new Set([
  "bell.m.hub",
  "bell.m.hubOn",
  "bell.m.hubNoAnswer",
  "bell.m.notAtPrompt",
]);

export function isHubBellItem(n: Notification): boolean {
  if (n.source === "hub") return true;
  if (n.subject.startsWith("record:hub-")) return true;
  if (n.subject.startsWith("record:not-at-prompt:")) return true;
  const k = n.msg?.key ?? "";
  return HUB_KEYS.has(k) || k.startsWith("bell.m.held.");
}

const hubWords = (
  b: { origin?: string; url?: string | null; company?: string } | null,
) =>
  b
    ? `${b.origin || hubOrigin(b.url ?? "") || "none"}${b.company ? ` (${b.company})` : ""}`
    : "none";

export async function noteHub(
  d: HubChangeDeps,
  now: HubNow,
): Promise<{
  kind: "same" | "bind" | "change" | "cleared";
  archived?: ArchivedHub;
  repick: number;
}> {
  const stateDir = d.stateDir();
  const bound = readHubBinding(stateDir);
  const sw = readHubSwitch(stateDir);
  if (sw && (!now.url || hubOrigin(now.url) !== hubOrigin(sw.from)))
    clearHubSwitch(stateDir);
  if (!now.url) {
    if (!bound) return { kind: "same", repick: 0 };
    d.bell().remove(isHubBellItem);
    return { kind: "cleared", repick: 0 };
  }
  const kind = decideHubBinding(bound, now);
  if (kind === "same") return { kind, repick: 0 };
  if (kind === "change") await d.stopLoops();
  const r = bindHub(
    {
      stateDir,
      now: d.now,
      readWorkspaces: d.readWorkspaces,
      writeWorkspaces: d.writeWorkspaces,
    },
    now,
  );
  if (r.kind !== "change" || !r.archived) return { kind: r.kind, repick: 0 };
  const store = d.bell();
  store.remove(isHubBellItem);
  const repick = r.archived.projects.length;
  if (repick) store.add({ ...pickNote(repick), link: HUB_CHANGE_PICK_LINK });
  d.audit(
    `Hub changed: ${hubWords(bound)} → ${hubWords({ url: now.url, company: now.company })}; its state is archived in ${r.archived.dir}; ${repick} project${repick === 1 ? "" : "s"} unlinked, to pick again`,
  );
  return { kind: "change", archived: r.archived, repick };
}

export async function retireHubToken(
  d: Pick<
    HubChangeDeps,
    "stateDir" | "readToken" | "revoke" | "forget" | "now"
  >,
  cfg: HubConfig,
): Promise<{ revoked: boolean; recorded: boolean }> {
  let token: string | null = null;
  let revoked = false;
  let recorded = false;
  try {
    token = await d.readToken(cfg);
  } catch {
    token = null;
  }
  if (token) {
    try {
      revoked = await d.revoke(cfg.url, token);
    } catch (e) {
      recordUnrevoked(
        d.stateDir(),
        { url: cfg.url, why: (e as Error).message, token },
        d.now?.(),
      );
      recorded = true;
    }
  }
  await d.forget(cfg).catch(() => undefined);
  keepHubCompanyName(undefined);
  forgetHubToken(undefined, Date.now(), { now: true });
  return { revoked, recorded };
}

export async function retryUnrevoked(
  d: Pick<HubChangeDeps, "stateDir" | "revoke">,
): Promise<number> {
  const stateDir = d.stateDir();
  let n = 0;
  for (const u of readUnrevoked(stateDir)) {
    const token = unrevokedToken(stateDir, u.id);
    try {
      if (token) await d.revoke(u.url, token);
    } catch {
      continue;
    }
    dropUnrevoked(stateDir, u.id);
    n++;
  }
  return n;
}

const hasToken = (c: HubConfig | null): c is HubConfig =>
  !!c && !!(c.tokenRef || c.tokenSource);

export async function hubUrlSaved(
  d: HubChangeDeps,
  before: HubConfig | null,
  url: string | null,
): Promise<void> {
  const was = before ? hubOrigin(before.url) : "";
  const moved = was !== (url ? hubOrigin(url) : "");
  if (moved && hasToken(before)) await retireHubToken(d, before);
  if (moved) await noteHub(d, { url });
}

export async function hubChangeAtStart(
  d: HubChangeDeps,
): Promise<{ kind: string }> {
  finishHubMove(d);
  let cfg: HubConfig | null = null;
  try {
    cfg = d.config();
  } catch {
    cfg = null;
  }
  const stateDir = d.stateDir();
  const bound = readHubBinding(stateDir);
  let kind = "same";
  if (cfg?.url) {
    if (
      bound &&
      decideHubBinding(bound, { url: cfg.url }) === "change" &&
      hasToken(cfg) &&
      d.owns(cfg)
    ) {
      await retireHubToken(d, { ...cfg, url: bound.url });
      const user = d.readUser();
      const hub = { ...((user.hub as Record<string, unknown>) ?? {}) };
      delete hub.token;
      delete hub.mcp_url;
      user.hub = hub;
      d.writeUser(user);
    }
    kind = (await noteHub(d, { url: cfg.url })).kind;
  }
  await retryUnrevoked(d).catch(() => 0);
  return { kind };
}

export async function defaultHubChangeDeps(): Promise<HubChangeDeps> {
  const [paths, wsm, hub, connect, audit, notes, cfg] = await Promise.all([
    import("../shared/paths.js"),
    import("../projects/environment-manager/workspaces.js"),
    import("./hub.js"),
    import("./hub-connect.js"),
    import("../logs-audit/audit.js"),
    import("../notifications/notification-service.js"),
    import("../shared/den-config.js"),
  ]);
  const cd = connect.defaultHubConnectDeps();
  const rotation = connect.hubTokenRotation();
  return {
    stateDir: () => paths.getStateDir(),
    readWorkspaces: () => wsm.readWorkspacesFile(),
    writeWorkspaces: (f, by) => wsm.writeWorkspacesFile(f, by),
    bell: () => notes.notificationDeps().store,
    stopLoops: async () => {
      const [dl, tools] = await Promise.all([
        import("./hub-delivery-service.js"),
        import("./hub-tools-service.js"),
      ]);
      dl.dropDeliveryState();
      tools.dropToolsWatch();
    },
    audit: (detail) =>
      audit.recordAction(null, {
        verb: "hub-change",
        detail: detail.slice(0, 400),
      }),
    readToken: cd.readToken,
    revoke: (url, token) => hub.hubRevoke(url, token),
    forget: cd.forget,
    owns: (c) => rotation.owns(c),
    config: () => hub.readHubConfig(),
    readUser: () =>
      structuredClone(cfg.readUserConfig()) as Record<string, unknown>,
    writeUser: (u) => cfg.writeUserConfig(u as never),
  };
}

type FetchOpt = { fetch?: typeof fetch };

export type FollowResult = "same" | "moved" | "refused";

const FAILURES = {
  badAddress: "Hub gave a new address that isn't a plain https address",
  noChallenge: "Hub gave no proof to check the new address with",
  unproven: "The new address didn't prove it's the same Hub",
  notSaved: "Den couldn't save the new address",
  movedBack: "Hub named an address it moved away from in the last day",
} as const;

type Failure = keyof typeof FAILURES;

const SUBJECT = "record:hub-address";
const FOLLOW_SCOPE = "workspace/den-server";
const LINK = "/settings#agents.hub";
const RETRY_MS = 15 * 60_000;
const NO_RETURN_MS = 24 * 60 * 60_000;

const hubFile = (stateDir: string, name: string) =>
  path.join(stateDir, "hub", name);
const markOf = (stateDir: string) => hubFile(stateDir, "move.json");
const pendingOf = (stateDir: string) => hubFile(stateDir, "move-pending.json");
const leftOf = (stateDir: string) => hubFile(stateDir, "moved-from.json");

const timeOf = (d: HubChangeDeps) => (d.now?.() ?? new Date()).getTime();

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

const digest = (s: string) => crypto.createHash("sha256").update(s).digest();

function newAddress(canonical: string): string | null {
  try {
    const u = new URL(canonical);
    const plain =
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      u.pathname === "/";
    return plain ? u.origin : null;
  } catch {
    return null;
  }
}

function readState<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
}

function writeState(file: string, v: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  writeFileAtomic(file, JSON.stringify(v), { mode: 0o600 });
}

interface Mark {
  to: string;
  why: Failure;
  at: number;
}

interface Left {
  origin: string;
  at: number;
}

function leftLately(d: HubChangeDeps): Left[] {
  const all = readState<Left[]>(leftOf(d.stateDir()));
  return Array.isArray(all)
    ? all.filter((l) => timeOf(d) - l.at < NO_RETURN_MS)
    : [];
}

function refuse(d: HubChangeDeps, to: string, why: Failure): "refused" {
  const stateDir = d.stateDir();
  const was = readState<Mark>(markOf(stateDir));
  writeState(markOf(stateDir), { to, why, at: timeOf(d) });
  if (was?.to === to && was.why === why) return "refused";
  const url = to.replace(/[^\x21-\x7e]/g, "?").slice(0, 200);
  d.audit(`Hub's new address ${url} not taken: ${FAILURES[why]}`);
  d.bell().add({
    kind: "service",
    subject: SUBJECT,
    scope: FOLLOW_SCOPE,
    text: `${FAILURES[why]} (${url}). Den keeps using the old address.`,
    msg: {
      key: `bell.m.hubFollow${why[0].toUpperCase()}${why.slice(1)}`,
      vars: { url },
    },
    link: LINK,
  });
  return "refused";
}

function saveAddress(d: HubChangeDeps, from: string, to: string): void {
  const user = d.readUser();
  const hub = { ...((user.hub as Record<string, unknown>) ?? {}) };
  hub.url = to;
  if (typeof hub.mcp_url === "string" && hubOrigin(hub.mcp_url) === from)
    hub.mcp_url = to + hub.mcp_url.slice(from.length);
  d.writeUser({ ...user, hub });
}

function configured(d: HubChangeDeps): HubConfig | null {
  try {
    return d.config();
  } catch {
    return null;
  }
}

interface Pending {
  from: string;
  to: string;
}

function carry(d: HubChangeDeps, from: string, to: string): void {
  const stateDir = d.stateDir();
  moveHubBinding(
    {
      stateDir,
      readWorkspaces: d.readWorkspaces,
      writeWorkspaces: d.writeWorkspaces,
    },
    hubOrigin(from),
    hubOrigin(to),
  );
  moveAgentHubTokens(stateDir, from, to);
  moveAgentsNotCovered(stateDir, from, to);
}

function applyMove(d: HubChangeDeps, { from, to }: Pending): boolean {
  const stateDir = d.stateDir();
  try {
    writeState(pendingOf(stateDir), { from, to });
    carry(d, from, to);
    saveAddress(d, hubOrigin(from), to);
  } catch {
    try {
      carry(d, to, from);
      fs.rmSync(pendingOf(stateDir), { force: true });
    } catch {
      return false;
    }
    return false;
  }
  const origin = hubOrigin(from);
  writeState(leftOf(stateDir), [
    ...leftLately(d).filter((l) => l.origin !== origin),
    { origin, at: timeOf(d) },
  ]);
  forgetHubToken(undefined, Date.now(), { now: true });
  fs.rmSync(markOf(stateDir), { force: true });
  d.audit(`Hub moved: ${origin} → ${to}; the same token is used there`);
  const bell = d.bell();
  bell.remove((n) => n.subject === SUBJECT);
  bell.add({
    kind: "service",
    subject: SUBJECT,
    scope: FOLLOW_SCOPE,
    text: `Hub moved to ${to}`,
    msg: { key: "bell.m.hubFollowed", vars: { url: to } },
    link: LINK,
  });
  fs.rmSync(pendingOf(stateDir), { force: true });
  return true;
}

function finishHubMove(d: HubChangeDeps): void {
  const pending = readState<Pending>(pendingOf(d.stateDir()));
  if (!pending) return;
  const url = configured(d)?.url;
  if (url === pending.from || url === pending.to) applyMove(d, pending);
  else fs.rmSync(pendingOf(d.stateDir()), { force: true });
}

export async function followHubMove(
  d: HubChangeDeps,
  opts: FetchOpt = {},
): Promise<FollowResult> {
  const cfg = configured(d);
  if (!cfg) return "same";
  const token = await d.readToken(cfg).catch(() => null);
  if (!token) return "same";
  const from = hubOrigin(cfg.url);
  let canonical: unknown;
  try {
    const who = await hubCall(
      `${cfg.url}/connect/whoami`,
      { method: "GET", headers: bearer(token) },
      opts,
    );
    canonical = who.canonical_url;
  } catch {
    return "same";
  }
  if (typeof canonical !== "string" || hubOrigin(canonical) === from) {
    fs.rmSync(markOf(d.stateDir()), { force: true });
    return "same";
  }
  const to = newAddress(canonical);
  if (!to) return refuse(d, canonical, "badAddress");
  if (leftLately(d).some((l) => l.origin === to))
    return refuse(d, to, "movedBack");
  const last = readState<Mark>(markOf(d.stateDir()));
  if (last?.to === to && timeOf(d) - last.at < RETRY_MS) return "refused";

  let nonce: string;
  let answer: string;
  try {
    const c = await hubCall(
      `${cfg.url}/api/install/move-challenge`,
      { method: "POST", headers: bearer(token) },
      opts,
    );
    if (typeof c.nonce !== "string" || typeof c.answer !== "string")
      return refuse(d, to, "noChallenge");
    nonce = c.nonce;
    answer = c.answer;
  } catch {
    return refuse(d, to, "noChallenge");
  }

  try {
    const proof = await hubCall(
      `${to}/.well-known/hub-move?nonce=${encodeURIComponent(nonce)}`,
      { method: "GET" },
      opts,
    );
    if (
      typeof proof.answer !== "string" ||
      !crypto.timingSafeEqual(digest(proof.answer), digest(answer))
    )
      return refuse(d, to, "unproven");
  } catch {
    return refuse(d, to, "unproven");
  }

  if (configured(d)?.url !== cfg.url) return "same";
  return applyMove(d, { from: cfg.url, to })
    ? "moved"
    : refuse(d, to, "notSaved");
}
