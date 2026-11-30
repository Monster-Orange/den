import type { Principal } from "../ui/server/request-guard.js";

export type ListAccess =
  | { ok: true }
  | {
      ok: false;
      status: 401 | 403;
      code: "signin_required" | "person_only";
    };

export function testInstallsListAccess(
  p: Principal | null | undefined,
  notAPerson: boolean,
): ListAccess {
  const person =
    !!p &&
    (p.kind === "person" || p.kind === "person-browser") &&
    !("testPerson" in p && p.testPerson) &&
    !("fixture" in p && p.fixture) &&
    !notAPerson;
  if (person) return { ok: true };
  return p
    ? { ok: false, status: 403, code: "person_only" }
    : { ok: false, status: 401, code: "signin_required" };
}

export type GrantAccess =
  | { ok: true }
  | { ok: false; code: "person_only" | "not_this_machine" };

export function fixtureGrantAccess(
  p: Principal | null | undefined,
  notAPerson: boolean,
  beyond: boolean,
): GrantAccess {
  const person = p?.kind === "person" && !p.testPerson && !notAPerson;
  if (!person) return { ok: false, code: "person_only" };
  if (beyond) return { ok: false, code: "not_this_machine" };
  return { ok: true };
}
