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

export function deriveRole(
  maintainerYml: unknown,
  override: unknown,
  signedIn?: string | null,
): { role: "lead" | "follower"; roleWhy: RoleWhy } {
  if (override !== undefined && override !== "lead" && override !== "follower")
    throw new Error(
      `server_agent.role (user.yml): lead or follower, not ${JSON.stringify(override)}`,
    );
  const r = resolveRole({
    maintainer: maintainerOf(maintainerYml),
    signedIn:
      signedIn === undefined ? (readWebOwner()?.login ?? null) : signedIn,
    override,
  });
  return { role: r.role, roleWhy: r.why };
}
