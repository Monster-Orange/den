import { afterEach, describe, expect, it } from "@jest/globals";
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { readRecord, writeRecord } from "../../../src/shared/agents/records.js";
import {
  resolveAgentsDeps,
  startAgent,
  startFolder,
} from "../../../src/agents/agent-ops.js";
import { recordedInProject } from "../../../src/agents/import-create-cli.js";
import {
  DEN_SERVICES_DIR,
  listWorkspaceServices,
} from "../../../src/projects/environment-manager/workspaces.js";
import {
  agentProjectFolders,
  agentServiceFolders,
} from "../../../src/projects/environment-manager/local-checkout.js";
import type {
  ServiceCatalog,
  WorkspaceConfig,
} from "../../../src/shared/types/index.js";
import { cleanupRigs, rig, type Rig } from "./helpers/rig.js";

const made: string[] = [];
afterEach(async () => {
  await cleanupRigs();
  for (const d of made.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

const repo = `lane-managed-${process.pid}-${Date.now()}`;
const branch = "feature-x";
const catalog: ServiceCatalog = { [repo]: { gh: `acme/${repo}` } };
const managedCfg = (): WorkspaceConfig => ({
  services: { [repo]: { mode: "managed", branch } },
});

const origin = `https://github.com/acme/${repo}.git`;

function checkout(root: string, remote: string, name = repo): string {
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  execFileSync("git", ["init", "-q", dir], {
    timeout: 90_000,
    killSignal: "SIGKILL",
  });
  execFileSync("git", ["-C", dir, "remote", "add", "origin", remote], {
    timeout: 90_000,
    killSignal: "SIGKILL",
  });
  return dir;
}

function tmp(prefix: string): string {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  made.push(dir);
  return dir;
}

async function managedRig(remote = origin) {
  const reposRoot = tmp("den-repos-");
  const local = checkout(reposRoot, remote);
  const cfg = managedCfg();
  const r: Rig = await rig({
    workspaceFolders: (ws, cwd) =>
      agentProjectFolders(ws, cfg, reposRoot, cwd, catalog),
    workspaceServices: (ws) => agentServiceFolders(ws, cfg, reposRoot, catalog),
  });
  return { r, local };
}

describe("a repo switched to managed mode on a branch", () => {
  it("relaunching an agent whose folder is the local checkout starts it there", async () => {
    const { r, local } = await managedRig();
    const d = resolveAgentsDeps(r.deps);
    const s = await startAgent(d, {
      workspace: "north",
      persona: "planner",
      folder: local,
    });
    expect(s.rec.cwd).toBe(local);
    const id = "relaunched";
    writeRecord(r.stateDir, {
      ...readRecord(r.stateDir, s.rec.id)!,
      id,
      repo,
      session: { id: "gone" } as never,
    });
    expect(recordedInProject(d, "north", local)).toBe(true);
    const again = await startAgent(d, {
      workspace: "north",
      persona: "planner",
      id,
    });
    expect(again.rec.cwd).toBe(local);
  });

  it("an agent started for the repo works in the local checkout, not the running copy", async () => {
    const { r, local } = await managedRig();
    const s = await startAgent(resolveAgentsDeps(r.deps), {
      workspace: "north",
      persona: "planner",
      repo,
    });
    expect(s.rec.cwd).toBe(local);
  });

  it("the managed checkout is refused, given by hand or recorded", async () => {
    const { r } = await managedRig();
    const running = checkout(path.join(DEN_SERVICES_DIR, repo), origin, branch);
    made.push(path.join(DEN_SERVICES_DIR, repo));
    const d = resolveAgentsDeps(r.deps);
    expect(() => startFolder(d, "north", running)).toThrow(
      /is not inside project north/,
    );
    expect(recordedInProject(d, "north", running)).toBe(false);
  });

  it("an agent recorded in that repo's checkout outside the repos folder relaunches there", async () => {
    const { r, local } = await managedRig();
    const elsewhere = checkout(tmp("den-elsewhere-"), origin, "work-copy");
    const d = resolveAgentsDeps(r.deps);
    const s = await startAgent(d, {
      workspace: "north",
      persona: "planner",
      folder: local,
    });
    writeRecord(r.stateDir, {
      ...readRecord(r.stateDir, s.rec.id)!,
      id: "elsewhere",
      cwd: elsewhere,
      repo,
      session: { id: "gone" } as never,
    });
    expect(recordedInProject(d, "north", elsewhere)).toBe(true);
    const again = await startAgent(d, {
      workspace: "north",
      persona: "planner",
      id: "elsewhere",
    });
    expect(again.rec.cwd).toBe(elsewhere);
  });

  it("issue 2253: a fresh start in a clone of that repo outside the repos folder starts there", async () => {
    const { r } = await managedRig();
    const elsewhere = checkout(tmp("den-elsewhere-"), origin, "work-copy");
    const d = resolveAgentsDeps(r.deps);
    expect(startFolder(d, "north", elsewhere)).toBe(elsewhere);
    const sub = path.join(elsewhere, "src");
    fs.mkdirSync(sub);
    expect(startFolder(d, "north", sub)).toBe(sub);
    const s = await startAgent(d, {
      workspace: "north",
      persona: "planner",
      folder: elsewhere,
    });
    expect(s.rec.cwd).toBe(elsewhere);
  });

  it("issue 2253: a fresh start outside the repos folder in a checkout with another remote is refused", async () => {
    const { r } = await managedRig();
    const other = checkout(
      tmp("den-other-"),
      "https://github.com/someone-else/other.git",
      "work-copy",
    );
    const plain = tmp("den-plain-");
    const d = resolveAgentsDeps(r.deps);
    for (const dir of [other, plain]) {
      let status: unknown;
      try {
        startFolder(d, "north", dir);
      } catch (e) {
        status = (e as { status?: unknown }).status;
      }
      expect(status).toBe(403);
    }
    await expect(
      startAgent(d, { workspace: "north", persona: "planner", folder: other }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("issue 2253: with no local checkout, a start with no folder runs in the project's folder, not the services copy", async () => {
    const reposRoot = tmp("den-repos-");
    const running = checkout(path.join(DEN_SERVICES_DIR, repo), origin, branch);
    made.push(path.join(DEN_SERVICES_DIR, repo));
    const cfg = managedCfg();
    const r: Rig = await rig({
      workspaceFolders: (ws, cwd) =>
        agentProjectFolders(ws, cfg, reposRoot, cwd, catalog),
      workspaceServices: (ws) =>
        agentServiceFolders(ws, cfg, reposRoot, catalog),
    });
    const d = resolveAgentsDeps(r.deps);
    const s = await startAgent(d, { workspace: "north", persona: "planner" });
    expect(s.rec.cwd).not.toBe(running);
    expect(s.rec.cwd).toBe(fs.realpathSync(d.workspaceDir("north")));
  });

  it("a folder with the repo's name but another remote is not the project's", async () => {
    const { r, local } = await managedRig(
      "https://github.com/someone-else/other.git",
    );
    expect(() =>
      startFolder(resolveAgentsDeps(r.deps), "north", local),
    ).toThrow(/is not inside project north/);
  });

  it("services still run from the managed checkout", () => {
    const [svc] = listWorkspaceServices(managedCfg(), catalog, "north");
    expect(svc.repoPath).toBe(path.join(DEN_SERVICES_DIR, repo, branch));
    expect(svc.mode).toBe("managed");
  });
});
