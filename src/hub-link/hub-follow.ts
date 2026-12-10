import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { moveAgentsNotCovered } from "./hub-agent-grant.js";
import { moveAgentHubTokens } from "./hub-agent-tokens.js";
import { hubOrigin, moveHubBinding } from "./hub-binding.js";
import { defaultHubChangeDeps, type HubChangeDeps } from "./hub-change.js";
import { forgetHubToken, hubCall, type HubConfig } from "./hub.js";

type FetchOpt = { fetch?: typeof fetch };

export type FollowResult = "same" | "moved" | "refused";

const FAILURES = {
  badAddress: "Hub gave a new address that isn't a plain https address",
  noChallenge: "Hub gave no proof to check the new address with",
  unproven: "The new address didn't prove it's the same Hub",
  notSaved: "Den couldn't save the new address",
} as const;

type Failure = keyof typeof FAILURES;

const SUBJECT = "record:hub-address";
const SCOPE = "workspace/den-server";
const LINK = "/settings#agents.hub";

const markOf = (stateDir: string) => path.join(stateDir, "hub", "move.json");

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

function readMark(stateDir: string): string {
  try {
    return fs.readFileSync(markOf(stateDir), "utf8");
  } catch {
    return "";
  }
}

function refuse(d: HubChangeDeps, to: string, why: Failure): "refused" {
  const stateDir = d.stateDir();
  const mark = JSON.stringify({ to, why });
  if (readMark(stateDir) === mark) return "refused";
  const url = to.replace(/[^\x21-\x7e]/g, "?").slice(0, 200);
  d.audit(`Hub's new address ${url} not taken: ${FAILURES[why]}`);
  d.bell().add({
    kind: "service",
    subject: SUBJECT,
    scope: SCOPE,
    text: `${FAILURES[why]} (${url}). Den keeps using the old address.`,
    msg: {
      key: `bell.m.hubFollow${why[0].toUpperCase()}${why.slice(1)}`,
      vars: { url },
    },
    link: LINK,
  });
  fs.mkdirSync(path.dirname(markOf(stateDir)), {
    recursive: true,
    mode: 0o700,
  });
  writeFileAtomic(markOf(stateDir), mark, { mode: 0o600 });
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
  try {
    saveAddress(d, from, to);
  } catch {
    return refuse(d, to, "notSaved");
  }
  const stateDir = d.stateDir();
  moveHubBinding(
    {
      stateDir,
      readWorkspaces: d.readWorkspaces,
      writeWorkspaces: d.writeWorkspaces,
    },
    from,
    to,
  );
  moveAgentHubTokens(stateDir, cfg.url, to);
  moveAgentsNotCovered(stateDir, cfg.url, to);
  forgetHubToken(undefined, Date.now(), { now: true });
  fs.rmSync(markOf(stateDir), { force: true });
  d.audit(`Hub moved: ${from} → ${to}; the same token is used there`);
  const bell = d.bell();
  bell.remove((n) => n.subject === SUBJECT);
  bell.add({
    kind: "service",
    subject: SUBJECT,
    scope: SCOPE,
    text: `Hub moved to ${to}`,
    msg: { key: "bell.m.hubFollowed", vars: { url: to } },
    link: LINK,
  });
  return "moved";
}

let following: Promise<void> | null = null;

export function followHubMoveNow(): Promise<void> {
  following ??= defaultHubChangeDeps()
    .then(followHubMove)
    .then(
      () => undefined,
      () => undefined,
    )
    .finally(() => (following = null));
  return following;
}
