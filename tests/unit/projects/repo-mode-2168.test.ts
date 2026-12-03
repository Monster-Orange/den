import { describe, expect, it } from "@jest/globals";
import {
  applyRepoMode,
  branchProblem,
  stacksOfRepo,
  switchRepoMode,
  type RepoModeIO,
} from "../../../src/projects/repo-mode.js";
import type { WorkspacesFile } from "../../../src/shared/types/index.js";
import type { StackConfig } from "../../../src/projects/stacks/types.js";

const file = (): WorkspacesFile => ({
  active: ["north"],
  workspaces: {
    north: {
      services: {
        shop: { mode: "dev-managed", path: "/me/shop" },
        "shop/worker": {
          mode: "dev-managed",
          path: "/me/shop",
          autostart: false,
        },
        billing: { mode: "managed", branch: "main" },
      },
    },
  } as unknown as WorkspacesFile["workspaces"],
});

function io(over: Partial<RepoModeIO> = {}) {
  const f = file();
  const writes: WorkspacesFile[] = [];
  const clones: string[] = [];
  const base: RepoModeIO = {
    read: () => f,
    write: (x) => writes.push(JSON.parse(JSON.stringify(x))),
    exists: () => true,
    clone: (repo, branch, ws) => {
      clones.push(`${repo}@${branch} (${ws})`);
      return `/den/services/${repo}/${branch}`;
    },
  };
  return { io: { ...base, ...over }, writes, clones, f };
}

describe("issue 2168: switching a project repo's mode, with a branch", () => {
  it("managed on a branch: every service of the repo, keeping auto-start off", () => {
    const f = file();
    const r = applyRepoMode(f, {
      workspace: "north",
      repo: "shop",
      mode: "managed",
      branch: "feature/proof-12",
    });
    expect(r.keys.sort()).toEqual(["shop", "shop/worker"]);
    expect(f.workspaces.north.services.shop).toEqual({
      mode: "managed",
      branch: "feature/proof-12",
    });
    expect(f.workspaces.north.services["shop/worker"]).toEqual({
      mode: "managed",
      branch: "feature/proof-12",
      autostart: false,
    });
    expect(f.workspaces.north.services.billing).toEqual({
      mode: "managed",
      branch: "main",
    });
  });

  it("managed with no branch is main", () => {
    const f = file();
    expect(
      applyRepoMode(f, { workspace: "north", repo: "shop", mode: "managed" })
        .branch,
    ).toBe("main");
  });

  it.each(["-x", "a..b", "a b", "", "x;rm"])(
    "branch %j is refused before anything is written",
    (b) => {
      expect(branchProblem(b)).toMatch(/not a branch name/);
      const t = io();
      expect(() =>
        switchRepoMode(
          { workspace: "north", repo: "shop", mode: "managed", branch: b },
          t.io,
        ),
      ).toThrow(/not a branch name/);
      expect(t.writes).toEqual([]);
      expect(t.clones).toEqual([]);
    },
  );

  it("a repo not in the project: refused with the next step, nothing written", () => {
    const t = io();
    expect(() =>
      switchRepoMode(
        { workspace: "north", repo: "nope", mode: "managed" },
        t.io,
      ),
    ).toThrow(/not in project "north".*repo_add/);
    expect(t.writes).toEqual([]);
  });

  it("an unknown project is refused", () => {
    const t = io();
    expect(() =>
      switchRepoMode(
        { workspace: "south", repo: "shop", mode: "managed" },
        t.io,
      ),
    ).toThrow(/no project "south"/);
  });
});

describe("issue 2169: switching to managed clones the branch", () => {
  it("clones the branch, then writes the mode", () => {
    const t = io();
    const r = switchRepoMode(
      { workspace: "north", repo: "shop", mode: "managed", branch: "pr-7" },
      t.io,
    );
    expect(t.clones).toEqual(["shop@pr-7 (north)"]);
    expect(r.cloned).toBe("/den/services/shop/pr-7");
    expect(t.writes).toHaveLength(1);
  });

  it("a clone that fails changes nothing and names the next step", () => {
    const t = io({
      clone: () => {
        throw new Error("Remote branch pr-9 not found");
      },
    });
    let msg = "";
    try {
      switchRepoMode(
        { workspace: "north", repo: "shop", mode: "managed", branch: "pr-9" },
        t.io,
      );
    } catch (e) {
      msg = (e as Error).message;
    }
    expect(msg).toContain("pr-9 not found");
    expect(msg).toMatch(/Nothing changed/);
    expect(msg).toMatch(/setup shop -w north/);
    expect(t.writes).toEqual([]);
  });

  it("dev-managed needs the checkout on disk; the error names the next step", () => {
    const t = io({ exists: () => false });
    expect(() =>
      switchRepoMode(
        {
          workspace: "north",
          repo: "billing",
          mode: "dev-managed",
          path: "/me/billing",
        },
        t.io,
      ),
    ).toThrow(/No local checkout found at \/me\/billing.*clone it there first/);
    expect(t.writes).toEqual([]);
  });

  it("dev-managed: no clone, the path is written", () => {
    const t = io();
    switchRepoMode(
      {
        workspace: "north",
        repo: "billing",
        mode: "dev-managed",
        path: "/me/billing",
      },
      t.io,
    );
    expect(t.clones).toEqual([]);
    expect(t.writes[0]!.workspaces.north.services.billing).toEqual({
      mode: "dev-managed",
      path: "/me/billing",
    });
  });
});

describe("issue 2169: --up restarts the stacks built from the repo", () => {
  it("names each stack of the repo, in order, and none of another repo", () => {
    const st = (name: string, repo: string) =>
      ({ name, repo }) as unknown as StackConfig;
    expect(
      stacksOfRepo(
        {
          web: st("web", "shop"),
          pay: st("pay", "billing"),
          jobs: st("jobs", "shop"),
        },
        "shop",
      ),
    ).toEqual(["web", "jobs"]);
    expect(stacksOfRepo({ pay: st("pay", "billing") }, "shop")).toEqual([]);
  });
});
