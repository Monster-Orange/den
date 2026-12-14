import { gitSigningBlock } from "../shared/agents/git-signing.js";
import { opTokenSourceError } from "./stores/op-token.js";

type Patched = { ok: true } | { ok: false; error: string };

const FIELDS = ["token", "name", "email", "signing_key"] as const;
type Field = (typeof FIELDS)[number];

function problem(key: string, field: Field, v: unknown): string | null {
  if (field === "token") {
    const why = opTokenSourceError(v);
    return why === null ? null : `${key}: never the token itself, ${why}`;
  }
  try {
    gitSigningBlock({ [field]: v });
    return null;
  } catch (e) {
    return `${key}: ${(e as Error).message.replace(/^agents\.git\.\w+: /, "")}`;
  }
}

function patch(
  user: Record<string, unknown>,
  path: readonly string[],
  v: unknown,
): Patched {
  const key = path.join(".");
  const field = path[path.length - 1] as Field;
  if (v !== null) {
    const why = problem(key, field, v);
    if (why) return { ok: false, error: why };
  }
  let at = user;
  for (const p of path.slice(0, -1)) {
    const next = at[p];
    at = at[p] =
      typeof next === "object" && next !== null && !Array.isArray(next)
        ? { ...(next as Record<string, unknown>) }
        : {};
  }
  if (v === null) delete at[field];
  else at[field] = v;
  return { ok: true };
}

export const AGENT_GITHUB_KEYS = [
  "agents.github.*",
  "agents.github_agents.**",
];

export const AGENT_GITHUB_SETTING_PATHS = [
  "agents.github",
  "agents.github_agents.*",
].flatMap((block) =>
  FIELDS.map((field) => ({
    key: `${block}.${field}`,
    patch: (u: Record<string, unknown>, v: unknown, key: string) =>
      patch(u, key.split("."), v),
  })),
);
