export interface AuthorAgent {
  install: string;
  agentKey: string | null;
  name: string;
}

const plain = (v: unknown, max = 128): string =>
  typeof v === "string"
    ? v
        .slice(0, max)
        .replace(/[\p{Cc}\p{Cf}\u2028\u2029()\u00b7]/gu, " ")
        .trim()
    : "";

export function readAuthorAgent(v: unknown): AuthorAgent | undefined {
  if (!v || typeof v !== "object") return undefined;
  const a = v as Record<string, unknown>;
  const key = plain(a.agent_key);
  return {
    install: plain(a.install),
    agentKey: key || null,
    name: plain(a.name),
  };
}

export const wireAuthorAgent = (a: AuthorAgent) => ({
  install: a.install,
  agent_key: a.agentKey,
  name: a.name,
});

export const agentOn = (a: AuthorAgent, fallback: string): string =>
  `${a.name || plain(fallback) || "an agent"} on ${a.install || "an unknown install"}`;

export function wireForwarded<T extends { authorAgent?: AuthorAgent }>({
  authorAgent,
  ...f
}: T) {
  return authorAgent ? { ...f, author_agent: wireAuthorAgent(authorAgent) } : f;
}

export const asAgent = <T extends object>(
  author: T,
  agent: AuthorAgent | undefined,
): T => (agent ? { ...author, kind: "agent" } : author);

const DECISION_KINDS = new Set(["approve", "request_changes", "held"]);

export function neverDecides(d: {
  author: { kind: string };
  kind?: string;
  intent?: string;
  decision?: unknown;
  heldState?: unknown;
  heldObject?: unknown;
}): void {
  if (d.author.kind !== "agent") return;
  d.intent = "info";
  if (d.kind && DECISION_KINDS.has(d.kind)) d.kind = "comment";
  delete d.decision;
  delete d.heldState;
  delete d.heldObject;
}

export const via = (v: string): string =>
  v === "hub_session" ? "Hub session" : "Hub token"; // words-ok: the agreed SEC-3 header the agent reads

export const quote = (t: string): string =>
  t
    .split("\n")
    .map((l) => `> ${l}`)
    .join("\n");

export const unconfirmedAuthor = (
  a: { kind: string; verified: string },
  o: { authorUnconfirmed?: () => boolean },
): boolean =>
  a.kind === "person" &&
  a.verified === "hub_token" &&
  !!o.authorUnconfirmed?.();
