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
import { inProject } from "../../../src/agents/import-create-cli.js";
import {
  DEN_SERVICES_DIR,
  conversationFolders,
  listWorkspaceServices,
} from "../../../src/projects/environment-manager/workspaces.js";
import { agentServiceFolders } from "../../../src/projects/environment-manager/local-checkout.js";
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

function checkout(root: string, remote: string): string {
  const dir = path.join(root, repo);
  fs.mkdirSync(dir, { recursive: true });
  execFileSync("git", ["init", "-q", dir]);
  execFileSync("git", ["-C", dir, "remote", "add", "origin", remote]);
  return dir;
}

async function managedRig(remote = `https://github.com/acme/${repo}.git`) {
  const reposRoot = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "den-repos-")),
  );
  made.push(reposRoot);
  const local = checkout(reposRoot, remote);
  const cfg = managedCfg();
  const r: Rig = await rig({
    workspaceFolders: (ws) => conversationFolders(ws, cfg, reposRoot, catalog),
    workspaceServices: () =>
      agentServiceFolders(
        listWorkspaceServices(cfg, catalog, "north"),
        cfg,
        catalog,
        reposRoot,
      ),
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
    expect(inProject(d, "north", local)).toBe(true);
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

  it("the managed checkout given as a folder is still refused", async () => {
    const { r } = await managedRig();
    const running = path.join(DEN_SERVICES_DIR, repo, branch);
    fs.mkdirSync(running, { recursive: true });
    made.push(path.join(DEN_SERVICES_DIR, repo));
    expect(() =>
      startFolder(resolveAgentsDeps(r.deps), "north", running),
    ).toThrow(/is not inside project north/);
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
