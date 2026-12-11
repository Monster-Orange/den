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
