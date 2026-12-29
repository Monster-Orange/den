import {
  afterAll,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import fs from "node:fs";
import path from "node:path";

const seen: NodeJS.ProcessEnv[] = [];
const records: { id: string; cwd: string }[] = [];
let health = "ok";

jest.mock("../../../src/projects/lifecycle-exec.js", () => ({
  collectLifecycleExec: async (req: { env: NodeJS.ProcessEnv }) => {
    seen.push(req.env);
    return { ok: true, lines: [] };
  },
}));
jest.mock(
  "../../../src/projects/environment-manager/service-runner.js",
  () => ({
    resolveService: () => ({
      address: "shop/web",
      repoPath: "/nowhere/shop",
      repoName: "shop",
      subsystem: "web",
    }),
    checkServiceHealth: async () => ({ health }),
    findDaemonByAddress: () => null,
    isDaemonVerifiablyDead: () => true,
    prepareServiceSecretEnv: async () => ({}),
    runServiceCommand: () => undefined,
  }),
);
jest.mock(
  "../../../src/projects/environment-manager/service-secret-spec.js",
  () => ({ serviceSecretEnvSpec: () => null }),
);
jest.mock("../../../src/projects/manifest/read-manifest.js", () => ({
  readManifest: () => null,
}));
jest.mock("../../../src/projects/manifest/placement.js", () => ({
  placementRefusal: () => null,
  servicePlacement: () => undefined,
}));
jest.mock("../../../src/projects/worktree-run/checkout.js", () => ({
  findWorktree: () => ({ ok: true, dir: "/w/feature", branch: "w/feature" }),
}));
let command = "npm run dev";
jest.mock("../../../src/projects/worktree-run/command.js", () => ({
  commandIn: () => ({ ok: true, command }),
}));
jest.mock("../../../src/shared/agents/records.js", () => ({
  listRecords: () => records,
}));

import { runStep } from "../../../src/projects/worktree-run/step.js";
import { worktreeServer } from "../../../src/projects/worktree-run/server.js";
import { dropRun, saveRun } from "../../../src/projects/worktree-run/store.js";
import { ROUTE_SINCE } from "../../../src/mcp/tool-context.js";
import { worktreeTarget } from "../../../src/projects/worktree-run/target.js";
import {
  clearSudoShims,
  getSudoEnv,
  setSudoPassword,
} from "../../../src/secrets/sudo-store.js";

const run = {
  id: "r1",
  address: "shop/web",
  workspace: "p",
  agent: "a-1",
  dir: "/w/feature",
  branch: "w/feature",
  command: "npm run dev",
  startedAt: 0,
  endsAt: 1,
  mainRan: false,
};
const shimOf = (env: NodeJS.ProcessEnv) =>
  (env.PATH ?? "").split(path.delimiter)[0]!;
const holdsPassword = (env: NodeJS.ProcessEnv) =>
  fs.existsSync(path.join(shimOf(env), "pw"));

beforeEach(() => {
  seen.length = 0;
  records.length = 0;
  health = "ok";
  command = "npm run dev";
  dropRun("shop/web");
});
afterAll(() => clearSudoShims());

describe("issue 3420: the admin password never reaches a worktree's up", () => {
  it("gives the worktree's up the asking sudo, and the main checkout's the usual one", async () => {
    setSudoPassword("not-a-real-password");
    const prewarm = jest.fn();
    const s = { env: () => getSudoEnv(), prewarm };
    await runStep(s, run, "up", true);
    expect(holdsPassword(seen[0]!)).toBe(false);
    expect(fs.existsSync(path.join(shimOf(seen[0]!), "sudo"))).toBe(true);
    expect(prewarm).not.toHaveBeenCalled();
    await runStep(s, run, "up", false);
    expect(holdsPassword(seen[1]!)).toBe(true);
    expect(prewarm).toHaveBeenCalledTimes(1);
  });
});

describe("issue 3420: the card and the start agree", () => {
  const ask = () =>
    worktreeTarget(() => null, "shop/web", "p", "w/feature", "a-1");

  it("counts a healthy service with no Den record as running", async () => {
    expect(await ask()).toMatchObject({ ok: true, mainRunning: true });
    health = "down";
    expect(await ask()).toMatchObject({ ok: true, mainRunning: false });
  });

  it("refuses another agent's folder and names that agent", async () => {
    records.push({ id: "b-2", cwd: "/w/feature/packages/api" });
    const r = await ask();
    expect(r.ok).toBe(false);
    expect(r.ok ? "" : r.error).toContain("b-2");
  });

  it("allows the asking agent's own folder", async () => {
    records.push({ id: "a-1", cwd: "/w/feature" });
    records.push({ id: "c-3", cwd: "/w/other" });
    expect(await ask()).toMatchObject({ ok: true });
  });
});

describe("issue 3420: what the pages and tools are told", () => {
  it("gives each run its service's address", () => {
    saveRun(run);
    const server = worktreeServer({
      urlFor: () => "https://web.shop.example.test",
      env: () => ({}),
      prewarm: () => {},
      endedAgents: async () => new Map(),
    });
    expect(server.runs()).toMatchObject([
      { address: "shop/web", url: "https://web.shop.example.test" },
    ]);
    dropRun("shop/web");
  });

  it("dates the self-end route to the release it ships in", () => {
    expect(ROUTE_SINCE["/api/agents/self/worktree-runs/end"]).toBe("0.4.133");
  });
});

describe("issue 3420: a command Den couldn't stop again", () => {
  it.each([
    "docker compose up -d",
    "cd web && docker-compose up",
    "podman run web",
    "opctl run",
  ])("is refused before anything starts (%s)", async (cmd) => {
    command = cmd;
    const r = await worktreeTarget(
      () => null,
      "shop/web",
      "p",
      "w/feature",
      "a-1",
    );
    expect(r.ok).toBe(false);
  });
});
