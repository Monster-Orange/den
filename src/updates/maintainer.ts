import { readWebOwner } from "../sign-in/web-owner.js";

export type RoleWhy = "maintainer" | "other" | "none" | "override";

const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

export function maintainerOf(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== "string" || !LOGIN.test(v))
    throw new Error(
      `maintainer (the distribution's config file): one GitHub login, like octocat (got ${JSON.stringify(v)})`,
    );
  return v;
}

export function resolveRole(a: {
  maintainer: string | null;
  signedIn: string | null;
  override?: "lead" | "follower";
}): { role: "lead" | "follower"; why: RoleWhy } {
  if (a.override === "follower") return { role: "follower", why: "override" };
  if (!a.maintainer) return { role: "follower", why: "none" };
  const mine =
    !!a.signedIn && a.signedIn.toLowerCase() === a.maintainer.toLowerCase();
  return mine
    ? { role: "lead", why: "maintainer" }
    : { role: "follower", why: "other" };
}

export type TeamVersion = "notify" | "ask" | "auto" | "off";

export const TEAM_VERSIONS: readonly TeamVersion[] = [
  "notify",
  "ask",
  "auto",
  "off",
];

export interface RoleInfo {
  role: "lead" | "follower";
  roleWhy: RoleWhy;
  maintainer: string | null;
  teamVersion: TeamVersion;
}

export function deriveRole(
  config: { maintainer?: unknown },
  user: { server_agent?: { role?: unknown; team_version?: unknown } },
  signedIn?: string | null,
): RoleInfo {
  const override = user.server_agent?.role;
  if (override !== undefined && override !== "lead" && override !== "follower")
    throw new Error(
      `server_agent.role (user.yml): lead or follower, not ${JSON.stringify(override)}`,
    );
  const tv = user.server_agent?.team_version;
  if (tv !== undefined && !TEAM_VERSIONS.includes(tv as TeamVersion))
    throw new Error(
      `server_agent.team_version: notify, ask, auto or off, not ${JSON.stringify(tv)}`,
    );
  const maintainer = maintainerOf(config.maintainer);
  const r = resolveRole({
    maintainer,
    signedIn:
      signedIn === undefined ? (readWebOwner()?.login ?? null) : signedIn,
    override,
  });
  return {
    role: r.role,
    roleWhy: r.why,
    maintainer,
    teamVersion: (tv as TeamVersion | undefined) ?? "ask",
  };
}
