import { FIXTURE_LABEL } from "../../shared/fixture-person.js";

export type FixtureProjectOp =
  | "create"
  | "activate"
  | "deactivate"
  | "delete"
  | "focus"
  | "use"
  | "rename";

export interface FixtureProjectAsk {
  testInstall: boolean;
  claimed: boolean;
  op: FixtureProjectOp;
  slug: string;
  fixtureMade: boolean;
  flags?: {
    cleanupDirectory?: boolean;
    cleanupDev?: boolean;
    cleanupDen?: boolean;
  };
  agents?: string;
}

export interface FixtureProjectRefusal {
  status: 403;
  code: "not_test_install" | "fixture_scope" | "fixture_not_its_project";
  error: string;
}

const ALLOWED: ReadonlySet<FixtureProjectOp> = new Set([
  "create",
  "activate",
  "deactivate",
  "delete",
]);

export function fixtureProjectRefusal(
  a: FixtureProjectAsk,
): FixtureProjectRefusal | null {
  const no = (
    code: FixtureProjectRefusal["code"],
    error: string,
  ): FixtureProjectRefusal => ({ status: 403, code, error });
  if (!a.testInstall)
    return no(
      "not_test_install",
      `The ${FIXTURE_LABEL} changes projects only on a test install.`,
    );
  if (a.claimed)
    return no(
      "fixture_scope",
      `An agent can't change projects as the ${FIXTURE_LABEL}.`,
    );
  if (!ALLOWED.has(a.op))
    return no(
      "fixture_scope",
      `The ${FIXTURE_LABEL} may create, activate, deactivate and delete its own projects: not ${a.op}.`,
    );
  if (a.op === "create") return null;
  if (!a.fixtureMade)
    return no(
      "fixture_not_its_project",
      `The ${FIXTURE_LABEL} may change only the projects it made: "${a.slug}" isn't one.`,
    );
  if (a.op === "delete") {
    const f = a.flags ?? {};
    if (f.cleanupDirectory || f.cleanupDev || f.cleanupDen)
      return no(
        "fixture_scope",
        `The ${FIXTURE_LABEL} deletes a project without removing any folder or clone.`,
      );
    if (a.agents !== undefined && a.agents !== "stop")
      return no(
        "fixture_scope",
        `The ${FIXTURE_LABEL} may only stop a deleted project's agents, not move them.`,
      );
  }
  return null;
}

let testInstallNow: () => boolean = () => false;

export function fixtureTestInstall(): boolean {
  try {
    return testInstallNow();
  } catch {
    return false;
  }
}

export function setFixtureTestInstall(fn: () => boolean): void {
  testInstallNow = fn;
}
