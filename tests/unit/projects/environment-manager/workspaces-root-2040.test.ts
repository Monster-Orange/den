import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  assertOwnWorkspaceDir,
  claimWorkspacesRoot,
  workspacesRootFor,
} from "../../../../src/projects/environment-manager/workspaces-root.js";

const made: string[] = [];
afterEach(() => {
  for (const d of made.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

function parent(): string {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ws2040-")));
  made.push(d);
  return d;
}

function install(at: string, name: string): string {
  const root = path.join(at, name);
  fs.mkdirSync(path.join(root, "config"), { recursive: true });
  return root;
}

describe("issue 2040: each install has its own workspaces folder", () => {
  it("the first install keeps the shared default; a second one beside it gets its own", () => {
    const p = parent();
    const a = install(p, "dist-a");
    const b = install(p, "dist-b");
    expect(workspacesRootFor(a, "den-workspaces")).toBe(
      path.join(p, "den-workspaces"),
    );
    claimWorkspacesRoot(a, "den-workspaces", []);
    const bRoot = workspacesRootFor(b, "den-workspaces");
    expect(bRoot).not.toBe(path.join(p, "den-workspaces"));
    expect(path.dirname(bRoot)).toBe(p);
    expect(path.basename(bRoot)).toMatch(/^den-workspaces-[0-9a-f]{8}$/);
    expect(claimWorkspacesRoot(b, "den-workspaces", []).dir).toBe(bRoot);
    expect(workspacesRootFor(a, "den-workspaces")).toBe(
      path.join(p, "den-workspaces"),
    );
  });

  it("a second install moves only its own .code-workspace files out of the shared folder, never clones", () => {
    const p = parent();
    const a = install(p, "dist-a");
    const b = install(p, "dist-b");
    const shared = path.join(p, "den-workspaces");
    fs.mkdirSync(path.join(shared, "x", "repo", ".git"), { recursive: true });
    fs.writeFileSync(path.join(shared, "x", "x.code-workspace"), "{}");
    fs.mkdirSync(path.join(shared, "y"), { recursive: true });
    fs.writeFileSync(path.join(shared, "y", "y.code-workspace"), "{}");
    claimWorkspacesRoot(a, "den-workspaces", ["x"]);
    const out = claimWorkspacesRoot(b, "den-workspaces", ["x", "y"]);
    expect(fs.existsSync(path.join(out.dir, "x", "x.code-workspace"))).toBe(
      true,
    );
    expect(fs.existsSync(path.join(out.dir, "y", "y.code-workspace"))).toBe(
      true,
    );
    expect(fs.existsSync(path.join(out.dir, "x", "repo"))).toBe(false);
    expect(fs.existsSync(path.join(shared, "x", "repo", ".git"))).toBe(true);
    expect(out.leftBehind).toEqual([path.join(shared, "x")]);
  });

  it("a stale owner (its checkout is gone) doesn't keep the shared folder", () => {
    const p = parent();
    const a = install(p, "dist-a");
    const b = install(p, "dist-b");
    claimWorkspacesRoot(a, "den-workspaces", []);
    fs.rmSync(a, { recursive: true, force: true });
    expect(workspacesRootFor(b, "den-workspaces")).toBe(
      path.join(p, "den-workspaces"),
    );
  });

  it("an unowned shared folder holding another install's projects goes only to an install that has one of them", () => {
    const p = parent();
    const live = install(p, "dist-live");
    const scratch = install(p, "dist-scratch");
    const shared = path.join(p, "den-workspaces");
    fs.mkdirSync(path.join(shared, "x"), { recursive: true });
    const scratchOut = claimWorkspacesRoot(scratch, "den-workspaces", []);
    expect(scratchOut.dir).not.toBe(shared);
    expect(fs.existsSync(scratchOut.dir)).toBe(false);
    expect(fs.existsSync(path.join(shared, ".den-owner.json"))).toBe(false);
    expect(claimWorkspacesRoot(live, "den-workspaces", ["x"]).dir).toBe(shared);
  });
});

describe("issue 2040: a delete refuses a folder this install didn't create", () => {
  it("install A can't delete under install B's folder, even by the shared default path", () => {
    const p = parent();
    const a = install(p, "dist-a");
    const b = install(p, "dist-b");
    const aRoot = claimWorkspacesRoot(a, "den-workspaces", []).dir;
    const bRoot = claimWorkspacesRoot(b, "den-workspaces", ["x"]).dir;
    fs.mkdirSync(path.join(bRoot, "x"), { recursive: true });
    expect(() => assertOwnWorkspaceDir(path.join(bRoot, "x"), b)).not.toThrow();
    expect(() => assertOwnWorkspaceDir(path.join(bRoot, "x"), a)).toThrow(
      /didn't create/,
    );
    fs.mkdirSync(path.join(aRoot, "x"), { recursive: true });
    expect(() => assertOwnWorkspaceDir(path.join(aRoot, "x"), b)).toThrow(
      /didn't create/,
    );
  });

  it("refuses a symlink that leads out of the install's own folder", () => {
    const p = parent();
    const a = install(p, "dist-a");
    const aRoot = claimWorkspacesRoot(a, "den-workspaces", []).dir;
    const outside = path.join(p, "elsewhere");
    fs.mkdirSync(outside);
    fs.symlinkSync(outside, path.join(aRoot, "x"));
    expect(() => assertOwnWorkspaceDir(path.join(aRoot, "x"), a)).toThrow(
      /outside/,
    );
  });

  it("refuses the folder root itself and anything above it", () => {
    const p = parent();
    const a = install(p, "dist-a");
    const aRoot = claimWorkspacesRoot(a, "den-workspaces", []).dir;
    expect(() => assertOwnWorkspaceDir(aRoot, a)).toThrow(/outside/);
    expect(() => assertOwnWorkspaceDir(p, a)).toThrow(/outside/);
  });
});

function names(root: string, ...ws: string[]): void {
  fs.mkdirSync(path.join(root, "config", "local"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "config", "local", "workspaces.yml"),
    "workspaces:\n" + ws.map((w) => `  ${w}: {}\n`).join(""),
  );
}

describe("issue 2040: an unowned shared folder another live install uses", () => {
  it("a second install with the same project name doesn't take it, even when it starts first", () => {
    const p = parent();
    const live = install(p, "dist-live");
    const scratch = install(p, "dist-scratch");
    names(live, "x");
    names(scratch, "x");
    const shared = path.join(p, "den-workspaces");
    fs.mkdirSync(path.join(shared, "x", "repo", ".git"), { recursive: true });
    const out = claimWorkspacesRoot(scratch, "den-workspaces", ["x"]);
    expect(out.dir).not.toBe(shared);
    expect(fs.existsSync(path.join(shared, ".den-owner.json"))).toBe(false);
  });

  it("a delete refuses a shared project another live install names", () => {
    const p = parent();
    const live = install(p, "dist-live");
    const scratch = install(p, "dist-scratch");
    names(live, "x");
    names(scratch, "x");
    const shared = path.join(p, "den-workspaces");
    fs.mkdirSync(path.join(shared, "x"), { recursive: true });
    fs.writeFileSync(
      path.join(shared, ".den-owner.json"),
      JSON.stringify({ distRoot: fs.realpathSync(scratch) }) + "\n",
    );
    expect(() =>
      assertOwnWorkspaceDir(path.join(shared, "x"), scratch),
    ).toThrow(/another install/);
  });
});
