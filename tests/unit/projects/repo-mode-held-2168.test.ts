import { describe, expect, it } from "@jest/globals";
import {
  repoModeAction,
  type RepoModeHeldDeps,
} from "../../../src/projects/repo-mode-held.js";
import type { RepoModeChange } from "../../../src/projects/repo-mode.js";

function deps(over: Partial<RepoModeHeldDeps> = {}) {
  const switched: RepoModeChange[] = [];
  const restarted: string[] = [];
  const d: RepoModeHeldDeps = {
    workspaceExists: (w) => w === "north" || w === "south",
    current: (repo, w) =>
      w === "north" && repo === "shop"
        ? { mode: "dev-managed" }
        : w === "north" && repo === "billing"
          ? { mode: "managed", branch: "main" }
          : null,
    localPath: (repo) => `/repos/${repo}`,
    switch: (c) => {
      switched.push(c);
      return {
        keys: [c.repo],
        added: false,
        mode: c.mode,
        ...(c.mode === "managed" ? { branch: c.branch ?? "main" } : {}),
        ...(c.mode === "managed"
          ? { cloned: `/den/services/${c.repo}/${c.branch}` }
          : {}),
      };
    },
    restart: async (repo, w) => {
      restarted.push(`${repo} (${w})`);
      return { ok: true, exitCode: 0, ready: true, lines: ["up"] };
    },
    ...over,
  };
  return { action: repoModeAction(d), switched, restarted };
}

const AGENT = { agent: "lane", project: "north" };

describe("issue 2168: repo_mode, held for the person's Allow", () => {
  it("managed on a branch: the review says the branch, the clone and the restart", async () => {
    const { action } = deps();
    const c = await action.check(
      { repo: "shop", mode: "managed", branch: "pr-41", up: true },
      AGENT,
    );
    expect(c.ok).toBe(true);
    if (!c.ok) return;
    expect(c.args).toEqual({
      repo: "shop",
      workspace: "north",
      mode: "managed",
      branch: "pr-41",
      up: true,
    });
    expect(c.summary).toMatch(/shop.*managed.*pr-41.*north/);
    expect(c.params).toMatchObject({
      from: "dev-managed",
      to: "managed (pr-41)",
    });
    expect(c.details.join("\n")).toMatch(/Clones/);
    expect(c.details.join("\n")).toMatch(/restarts/);
  });

  it("runs the switch, then the restart, and reports both", async () => {
    const { action, switched, restarted } = deps();
    const r = (await action.run({
      repo: "shop",
      workspace: "north",
      mode: "managed",
      branch: "pr-41",
      up: true,
    })) as Record<string, unknown>;
    expect(switched).toEqual([
      { workspace: "north", repo: "shop", mode: "managed", branch: "pr-41" },
    ]);
    expect(restarted).toEqual(["shop (north)"]);
    expect(r).toMatchObject({
      ok: true,
      branch: "pr-41",
      restart: { ok: true },
    });
  });

  it("without up: no restart, and the answer says how to restart", async () => {
    const { action, restarted } = deps();
    const r = (await action.run({
      repo: "shop",
      workspace: "north",
      mode: "managed",
      branch: "main",
    })) as Record<string, unknown>;
    expect(restarted).toEqual([]);
    expect(String(r.next)).toMatch(/service_try|up: true/);
  });

  it("dev-managed points at the checkout in the repos folder", async () => {
    const { action, switched } = deps();
    await action.run({
      repo: "billing",
      workspace: "north",
      mode: "dev-managed",
    });
    expect(switched[0]).toEqual({
      workspace: "north",
      repo: "billing",
      mode: "dev-managed",
      path: "/repos/billing",
    });
  });

  it.each([
    [{ repo: "shop", mode: "sideways" }, /mode is managed or dev-managed/],
    [{ mode: "managed" }, /give repo/],
    [{ repo: "shop", mode: "managed", branch: "-rf" }, /not a branch name/],
    [
      { repo: "shop", mode: "dev-managed", branch: "pr-1" },
      /branch goes with managed/,
    ],
    [{ repo: "nope", mode: "managed" }, /not in project "north".*repo_add/],
    [
      { repo: "shop", mode: "managed", workspace: "south" },
      /you work in project "north"/,
    ],
    [{ repo: "billing", mode: "managed" }, /already managed on main/],
  ])("refuses %j with the next step", async (a, why) => {
    const { action } = deps();
    const c = await action.check(a, AGENT);
    expect(c.ok).toBe(false);
    if (c.ok) return;
    expect(c.error).toMatch(why);
  });

  it("a failed switch is an error the agent can act on, and nothing restarts", async () => {
    const { action, restarted } = deps({
      switch: () => {
        throw new Error(
          "shop: could not clone branch pr-9: not found. Nothing changed.",
        );
      },
    });
    const r = (await action.run({
      repo: "shop",
      workspace: "north",
      mode: "managed",
      branch: "pr-9",
      up: true,
    })) as Record<string, unknown>;
    expect(r).toMatchObject({ ok: false });
    expect(String(r.error)).toMatch(/Nothing changed/);
    expect(restarted).toEqual([]);
  });
});
