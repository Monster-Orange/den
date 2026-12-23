import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  checkReadAllow,
  runReadAllow,
  type ReadAllowDeps,
} from "../../../src/agents/read-allow-held.js";
import { readGrants } from "../../../src/agents/read-grants.js";

let tmp: string;
let home: string;
let stateDir: string;
let restarted: string[];

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-allow-")));
  home = path.join(tmp, "home");
  stateDir = path.join(tmp, "state");
  fs.mkdirSync(path.join(home, "logs"), { recursive: true });
  fs.mkdirSync(path.join(home, ".ssh"), { recursive: true });
  fs.mkdirSync(stateDir);
  restarted = [];
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const deps = (): ReadAllowDeps => ({
  stateDir,
  home,
  record: (id, project) => {
    if (id !== "builder") throw new Error("no such agent");
    return { id, workspace: project ?? "den" };
  },
  restart: async (id) => void restarted.push(id),
  now: () => "2026-12-23T00:00:00.000Z",
});
const ask = (over: Record<string, unknown> = {}) => ({
  agent: "builder",
  project: "den",
  path: path.join(home, "logs"),
  ...over,
});

describe("asking to let an agent read one more place (issue 3379)", () => {
  it("is put to the person, naming agent and path", () => {
    const c = checkReadAllow(deps(), ask());
    expect(c).toMatchObject({
      ok: true,
      personOnly: true,
      args: ask(),
      params: { agent: "builder", path: "~/logs" },
    });
    expect(c.ok && c.detailKeys.map((k) => k.key)).toContain(
      "ap.det.agent_read_allow.what",
    );
  });

  it.each<[string, Record<string, unknown>]>([
    ["a place no setting opens", { path: "~ssh" }],
    ["a relative path", { path: "logs" }],
    ["an unknown agent", { agent: "nobody" }],
  ])("refuses %s", (_n, over) => {
    const o = over.path === "~ssh" ? { path: path.join(home, ".ssh") } : over;
    expect(checkReadAllow(deps(), ask(o)).ok).toBe(false);
  });

  it("another project's agent can't ask for this one", () => {
    expect(
      checkReadAllow(deps(), ask(), { agent: "x", project: "other" }).ok,
    ).toBe(false);
  });

  it("allowed: kept for that agent only, then it restarts after its turn", async () => {
    expect(await runReadAllow(deps(), ask())).toMatchObject({ ok: true });
    expect(
      readGrants(stateDir, { workspace: "den", agent: "builder" }),
    ).toEqual([
      {
        path: path.join(home, "logs"),
        by: "coach",
        at: "2026-12-23T00:00:00.000Z",
      },
    ]);
    expect(restarted).toEqual(["builder"]);
  });

  it("names and keeps the real place behind a link, and only that (3424)", async () => {
    const link = path.join(home, "shortcut");
    fs.symlinkSync(path.join(home, "logs"), link);
    const c = checkReadAllow(deps(), ask({ path: link }));
    expect(c.ok && c.args.path).toBe(path.join(home, "logs"));
  });

  it("is not kept when the place became a link elsewhere after the card (3424)", async () => {
    fs.mkdirSync(path.join(home, "elsewhere"));
    fs.rmSync(path.join(home, "logs"), { recursive: true });
    fs.symlinkSync(path.join(home, "elsewhere"), path.join(home, "logs"));
    expect(await runReadAllow(deps(), ask())).toMatchObject({ ok: false });
    expect(
      readGrants(stateDir, { workspace: "den", agent: "builder" }),
    ).toEqual([]);
  });

  it("checks again when it runs: a path that became closed is not kept", async () => {
    fs.rmSync(path.join(home, "logs"), { recursive: true });
    fs.symlinkSync(path.join(home, ".ssh"), path.join(home, "logs"));
    expect(await runReadAllow(deps(), ask())).toMatchObject({ ok: false });
    expect(restarted).toEqual([]);
  });
});

describe("the card's Settings link (3424)", () => {
  it.each([
    ["running", undefined],
    ["stopped", "2026-12-23"],
  ])("names the agent and project for a %s agent", (_n, stoppedAt) => {
    const d: ReadAllowDeps = {
      ...deps(),
      record: (id) => ({ id, workspace: "den", stoppedAt }),
    };
    const c = checkReadAllow(d, ask());
    expect(c.ok && c.detailKeys?.[1]?.vars).toEqual({
      id: "builder",
      project: "den",
      settings: "Settings",
    });
  });
});

describe("an Allow and the agent's restart (issue 3379)", () => {
  const stopped = (): ReadAllowDeps => ({
    ...deps(),
    record: (id) => ({ id, workspace: "den", stoppedAt: "2026-12-23" }),
  });

  it("is not waited for", async () => {
    const d = { ...deps(), restart: () => new Promise<never>(() => undefined) };
    expect((await runReadAllow(d, ask())).ok).toBe(true);
  }, 2_000);

  it("does not start a stopped agent, and says its next start has it", async () => {
    const c = checkReadAllow(stopped(), ask());
    expect(c.ok && c.detailKeys?.map((k) => k?.key)).toEqual([
      "ap.det.agent_read_allow.what",
      "ap.det.agent_read_allow.stopped",
    ]);
    await runReadAllow(stopped(), ask());
    expect(restarted).toEqual([]);
    expect(
      readGrants(stateDir, { workspace: "den", agent: "builder" }),
    ).toHaveLength(1);
  });
});
