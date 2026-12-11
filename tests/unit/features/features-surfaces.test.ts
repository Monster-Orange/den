import { describe, expect, it, jest } from "@jest/globals";
import { approvalsState, toolsFor } from "../../../src/mcp/tools.js";
import { featureLines } from "../../../src/doctor/doctor-command.js";
import {
  onboardingChecks,
  type OnboardDeps,
} from "../../../src/doctor/doctor-onboard.js";
import { tickSchedules } from "../../../src/gate/verify-schedule-routes.js";
import {
  criticalShell,
  isWriteKind,
  listAct,
} from "../../../src/settings/ui/write-kinds.js";

const OFF = { verify: false, releases: false };
const ON = { verify: true, releases: true };
const mcp = (features: typeof ON) => ({
  actions: [],
  runTestsEnvs: [],
  logsRemote: false,
  approvals: true,
  features,
});
const SCOPE = { project: "north", actor: "agent:x" } as never;

describe("issue 2486: MCP tools", () => {
  it.each([
    ["the whole Den", undefined],
    ["a project's agent", SCOPE],
  ])("off: %s gets neither verify_run nor release_status", (_, scope) => {
    const names = toolsFor(mcp(OFF), scope).map((t) => t.name);
    expect(names).not.toContain("verify_run");
    expect(names).not.toContain("release_status");
    expect(names).toContain("status");
  });

  it("on: both are there", () => {
    const names = toolsFor(mcp(ON)).map((t) => t.name);
    expect(names).toContain("verify_run");
    expect(names).toContain("release_status");
  });

  it("the held-writes text names verify_run only when Verify is on", () => {
    expect(approvalsState(mcp(OFF))).not.toContain("verify_run");
    expect(approvalsState(mcp(ON))).toContain("verify_run");
  });
});

const deps = (over: Partial<OnboardDeps> = {}): OnboardDeps => ({
  nodeVersion: "22.14.0",
  platform: "linux",
  which: () => true,
  dockerRepos: () => [],
  dockerUp: () => true,
  webUrl: "http://localhost:47001",
  address: () => "https://acme.local.example.com",
  probeWeb: async () => ({ kind: "up", version: "9.9.9" }),
  mcpCall: () => ({ ok: true }),
  approvals: () => true,
  bin: "./bin/acme",
  ...over,
});

describe("issue 2486: Doctor", () => {
  it("has no features row when nothing is wrong", async () => {
    const all = await onboardingChecks(deps({ featureProblems: () => [] }));
    expect(all.map((c) => c.id)).not.toContain("features");
    expect(featureLines(() => [])).toEqual([]);
  });

  it("warns for a value that is not a boolean, naming the key", async () => {
    const bad = () => [{ key: "features.verify", got: '"yes"' }];
    const all = await onboardingChecks(deps({ featureProblems: bad }));
    const row = all.find((c) => c.id === "features");
    expect(row?.status).toBe("warn");
    expect(row?.detail).toContain("features.verify");
    const lines = featureLines(bad);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("features.verify");
  });
});

describe("issue 2486: Verify schedules", () => {
  it("a tick with Verify off reads and runs nothing", async () => {
    const stateDir = jest.fn(() => "/nowhere");
    const notes = await tickSchedules({
      enabled: () => false,
      stateDir,
    } as never);
    expect(notes).toEqual([]);
    expect(stateDir).not.toHaveBeenCalled();
  });
});

const navOf = (features: typeof ON) => [
  ...(features.verify ? [{ id: "verify" }] : []),
  ...(features.releases ? [{ id: "release" }] : []),
];
const ctx = (features: typeof ON) => ({
  shell: { t: (k: string) => k, orderedNav: () => navOf(features) },
});
const kinds = (features: typeof ON) =>
  criticalShell(ctx(features), { id: "r", label: "l" }, ["verify_run"])
    .groups.flatMap((g: { items: { value: string }[] }) => g.items)
    .map((i: { value: string }) => i.value);

describe("issue 2486: the critical-writes Settings row", () => {
  it("lists verify_run only when Verify is on", () => {
    expect(kinds(OFF)).not.toContain("verify_run");
    expect(kinds(OFF)).toContain("repo_add");
    expect(kinds(ON)).toContain("verify_run");
  });

  it("saving with Verify off keeps a stored verify_run", async () => {
    let saved = "";
    await listAct(
      "r|set",
      ["verify_run"],
      ["repo_add"],
      (v: string) => {
        saved = v;
      },
      ((k: string) => isWriteKind(k, navOf(OFF))) as never,
    );
    expect(saved.split(", ").sort()).toEqual(["repo_add", "verify_run"]);
  });
});
