import { createHash, randomBytes } from "crypto";
import { FIXTURE_READ_DENY } from "../test-installs/fixture-person.js";
import {
  AGENT_VIEW_MINUTES,
  AGENT_VIEW_RANGE,
} from "../sign-in/web-session.js";

export { AGENT_VIEW_MINUTES, AGENT_VIEW_RANGE };

export const AGENT_VIEW_LINK_PARAM = "agent_view";
export const AGENT_VIEW_VIA = "agent-view";
export const AGENT_VIEW_LINK_TTL_MS = 60_000;
export { AGENT_VIEW_LINK_NOTE } from "./agent-view-note.js";
const MAX_PENDING = 64;

const CODE_RE = /^v1\.[A-Za-z0-9_-]{43}$/;

export interface AgentViewFor {
  agent: string;
  workspace: string;
}

export class AgentViewCodes {
  private readonly pending = new Map<
    string,
    AgentViewFor & { expiresAt: number }
  >();
  constructor(private readonly now: () => number = Date.now) {}

  private prune(): void {
    const t = this.now();
    for (const [k, v] of this.pending)
      if (v.expiresAt <= t) this.pending.delete(k);
    while (this.pending.size >= MAX_PENDING) {
      const first = this.pending.keys().next().value;
      if (first === undefined) break;
      this.pending.delete(first);
    }
  }

  mint(
    who: AgentViewFor,
    ttlMs: number = AGENT_VIEW_LINK_TTL_MS,
  ): { code: string; expiresAt: number } {
    this.prune();
    const code = `v1.${randomBytes(32).toString("base64url")}`;
    const expiresAt = this.now() + ttlMs;
    this.pending.set(hash(code), { ...who, expiresAt });
    return { code, expiresAt };
  }

  redeem(code: string): AgentViewFor | null {
    if (!CODE_RE.test(code)) return null;
    const k = hash(code);
    const hit = this.pending.get(k);
    this.pending.delete(k);
    if (!hit || hit.expiresAt <= this.now()) return null;
    return { agent: hit.agent, workspace: hit.workspace };
  }
}

function hash(code: string): string {
  return createHash("sha256").update(code).digest("hex");
}

export function agentViewExpired(
  createdAt: number,
  now: number,
  minutes: number,
): boolean {
  return now - createdAt >= minutes * 60_000;
}

export function agentViewRefusedText(agent: string): string {
  return `${agent}'s view of this Den is read-only: it opens pages and reads, and changes nothing.`;
}

export function agentViewOffText(cli: string): string {
  return `Agents' read-only page views are off on this install (Settings › Access, or \`${cli} config web.agent_view=true\` to turn them on). Ask your person to look at the page, or to turn views on.`;
}

const VIEW_SIGNIN_DENY: readonly RegExp[] = [
  /^\/attest$/,
  /^\/signin$/,
  /^\/api\/github\/signin(?:\/|$)/,
  /^\/api\/signin\//,
  /^\/hub\/callback$/,
  /^\/embed\/connect$/,
  /^\/api\/web-url\/probe$/,
];

export function isAgentViewLink(url: URL): boolean {
  return (
    url.pathname === "/auth" && url.searchParams.has(AGENT_VIEW_LINK_PARAM)
  );
}

export function agentViewScopeRefusal(
  method: string,
  pathname: string,
  cls: string | null,
  agent: string,
): string | null {
  const m = method.toUpperCase();
  const refused = agentViewRefusedText(agent);
  if (m === "GET" || m === "HEAD") {
    if (
      FIXTURE_READ_DENY.some((re) => re.test(pathname)) ||
      VIEW_SIGNIN_DENY.some((re) => re.test(pathname))
    )
      return refused;
    if (!pathname.startsWith("/api/"))
      return cls === "mutating" || cls === "shell-grade" ? refused : null;
    return cls === "readonly" ? null : refused;
  }
  return m === "POST" && pathname === "/api/session/logout" ? null : refused;
}
