import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import childProcess, { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  agentProjectFolders,
  agentServiceFolders,
} from "../../../src/projects/environment-manager/local-checkout.js";
import type {
  ServiceCatalog,
  WorkspaceConfig,
} from "../../../src/shared/types/index.js";

const AGENTS = 21;
const REPOS = 12;
const made: string[] = [];
let calls = 0;

function tmp(prefix: string): string {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  made.push(dir);
  return dir;
}

const realGit = "git";

function gitCalls(): number {
  return calls;
}

beforeEach(() => {
  calls = 0;
  for (const fn of ["execSync", "execFileSync", "spawnSync"] as const) {
    const orig = childProcess[fn] as (...a: unknown[]) => unknown;
    jest.spyOn(childProcess, fn).mockImplementation(((...a: unknown[]) => {
      if (String(a[0]).split(" ")[0] === "git") calls++;
      return orig(...a);
    }) as never);
  }
});

afterEach(() => {
  jest.restoreAllMocks();
  for (const d of made.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

function rig() {
  const reposRoot = tmp("den-repos-");
  const catalog: ServiceCatalog = {};
  const services: WorkspaceConfig["services"] = {};
  for (let i = 0; i < REPOS; i++) {
    const name = `svc-${process.pid}-${i}`;
    const dir = path.join(reposRoot, name);
    execFileSync(realGit, ["init", "-q", dir], {
      timeout: 90_000,
      killSignal: "SIGKILL",
    });
    execFileSync(
      realGit,
      [
        "-C",
        dir,
        "remote",
        "add",
        "origin",
        `https://github.com/acme/${name}.git`,
      ],
      { timeout: 90_000, killSignal: "SIGKILL" },
    );
    catalog[name] = { gh: `acme/${name}` };
    services[name] = { mode: "managed", branch: "main" };
  }
  const cfg: WorkspaceConfig = { services };
  return { reposRoot, catalog, cfg };
}

function pass(r: ReturnType<typeof rig>) {
  const out: { address: string; path: string }[][] = [];
  for (let a = 0; a < AGENTS; a++)
    out.push(agentServiceFolders(`ws-${a}`, r.cfg, r.reposRoot, r.catalog));
  return out;
}

describe("issue 2275: finding a managed repo's local checkout", () => {
  it("spawns no git after the first pass over 21 agents and 12 repos", () => {
    const r = rig();
    const first = pass(r);
    const afterFirst = gitCalls();
    expect(afterFirst).toBeGreaterThan(0);
    const second = pass(r);
    expect(gitCalls() - afterFirst).toBe(0);
    expect(second).toEqual(first);
    expect(first[0].map((s) => s.path).sort()).toEqual(
      Object.keys(r.catalog)
        .map((n) => path.join(r.reposRoot, n))
        .sort(),
    );
  });

  it("sees a changed origin on the next call", () => {
    const r = rig();
    const name = Object.keys(r.catalog)[0];
    const dir = path.join(r.reposRoot, name);
    expect(
      agentServiceFolders("ws", r.cfg, r.reposRoot, r.catalog).some(
        (s) => s.path === dir,
      ),
    ).toBe(true);
    execFileSync(
      realGit,
      [
        "-C",
        dir,
        "remote",
        "set-url",
        "origin",
        "https://github.com/other/elsewhere.git",
      ],
      { timeout: 90_000, killSignal: "SIGKILL" },
    );
    expect(
      agentServiceFolders("ws", r.cfg, r.reposRoot, r.catalog).some(
        (s) => s.path === dir,
      ),
    ).toBe(false);
  });

  it("finds an agent's checkout top from its folder once, not on every call", () => {
    const r = rig();
    const name = Object.keys(r.catalog)[0];
    const sub = path.join(r.reposRoot, name, "src");
    fs.mkdirSync(sub, { recursive: true });
    agentProjectFolders("ws", r.cfg, r.reposRoot, sub, r.catalog);
    const afterFirst = gitCalls();
    for (let a = 0; a < AGENTS; a++)
      agentProjectFolders("ws", r.cfg, r.reposRoot, sub, r.catalog);
    expect(gitCalls() - afterFirst).toBe(0);
  });
});
