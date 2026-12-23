/**
 * @jest-environment node
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

jest.mock("../../../src/projects/stacks/status", () => ({
  loadStackContext: () => ({
    workspace: "main",
    denWorkspace: "mine",
    stacks: {
      away: {
        name: "away",
        dir: "../other",
        database: { service: "db" },
        files: ["compose.yml"],
      },
      shop: {
        name: "shop",
        database: { service: "db" },
        files: ["compose.yml"],
      },
    },
  }),
}));
jest.mock("../../../src/projects/stacks/targets", () => ({
  composeServiceNames: () => ["api", "db"],
  stackRepoPath: () => "/repos/shop",
}));
jest.mock("../../../src/projects/stacks/config", () => ({
  readManifestStacks: (ws: string) =>
    ws === "mine" ? { shop: {}, away: {} } : {},
}));
jest.mock("../../../src/projects/environment-manager/workspaces", () => ({
  getWorkspaceByName: () => null,
  listWorkspaceServices: () => [],
}));
jest.mock("../../../src/projects/stacks/runtime", () => ({
  stackOwner: () => "ours",
  projectOwnership: () => ({
    project: "shop-main",
    known: !process.env.REHEARSAL_UNKNOWN,
    foreign: process.env.REHEARSAL_FOREIGN ? ["x"] : [],
  }),
  resolve: () => ({ services: { api: { build: { context: "/repos/shop" } } } }),
}));

import { findTarget } from "../../../src/projects/rehearsal/target";
import { rehearsalActions } from "../../../src/projects/rehearsal/held";
import {
  HELD_WRITE_RISK,
  criticalWhy,
} from "../../../src/approvals/approval-policy";
import { fakeDocker } from "./helpers/rehearsal-docker";

const NAMES = ["db_rollback_rehearse", "image_rollback_keep"];

describe("the rehearsal's held writes", () => {
  test("always ask a person", () => {
    for (const name of NAMES) {
      expect(HELD_WRITE_RISK[name]).toMatchObject({
        risk: "critical",
        personal: "keep",
      });
      expect(criticalWhy(name, false)).toBeTruthy();
    }
  });

  test("another project's service is refused", () => {
    expect(findTarget("shop/api", undefined, "mine", true).ok).toBe(true);
    expect(findTarget("shop/api", undefined, "theirs", true)).toMatchObject({
      ok: false,
      code: "other_project",
    });
  });

  test("a Compose project with containers not this stack's is refused", () => {
    process.env.REHEARSAL_FOREIGN = "1";
    try {
      expect(findTarget("shop/api", undefined, "mine", true)).toMatchObject({
        ok: false,
        code: "not_this_stack",
      });
    } finally {
      delete process.env.REHEARSAL_FOREIGN;
    }
  });

  test("ownership that can't be checked is refused", () => {
    process.env.REHEARSAL_UNKNOWN = "1";
    try {
      expect(findTarget("shop/api", undefined, "mine", true)).toMatchObject({
        code: "not_this_stack",
      });
    } finally {
      delete process.env.REHEARSAL_UNKNOWN;
    }
  });

  test("a stack whose compose files are outside its repo is refused", () => {
    expect(findTarget("away/api", undefined, "mine", true)).toMatchObject({
      ok: false,
      code: "outside_project",
    });
  });

  test("the card names the project, not the stack's namespace", async () => {
    const found = findTarget("shop/api", undefined, "mine", true);
    expect(found).toMatchObject({
      plan: { workspace: "mine", target: { composeProject: "shop-main" } },
    });
  });

  test("a project's agent can't name another project", async () => {
    const docker = fakeDocker();
    const actions = rehearsalActions({
      docker: docker.run,
      stateDir: () => os.tmpdir(),
      find: findTarget,
      now: () => 0,
    });
    const c = await actions.image_rollback_keep!.check(
      { service: "shop/api", project: "mine" },
      { agent: "x", project: "theirs" },
    );
    expect(c.ok).toBe(false);
    expect(!c.ok && c.error).toMatch(/^rehearsal\.other_project:/);
    expect(docker.argv()).toEqual([]);
  });

  test("the tag is held, then done, and names the tag and the image", async () => {
    const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "keep-"));
    const docker = fakeDocker({
      labels: {
        "den.stack.owner": "ours",
        "com.docker.compose.project.config_files": "/repos/shop/compose.yml",
      },
    });
    let now = new Date(2026, 11, 22, 20, 5).getTime();
    const action = rehearsalActions({
      docker: docker.run,
      stateDir: () => stateDir,
      find: findTarget,
      now: () => now,
    }).image_rollback_keep!;
    const c = await action.check(
      { service: "shop/api" },
      { agent: "x", project: "mine" },
    );
    if (!c.ok) throw new Error(c.error);
    expect(docker.writes()).toEqual([]);
    expect(c.detailKeys?.map((k) => k!.key)).toEqual(
      ["service", "image", "tag", "keeps"].map(
        (k) => `ap.det.image_rollback_keep.${k}`,
      ),
    );
    now += 3_600_000;
    expect(await action.run(c.args)).toEqual({
      ok: true,
      tag: "shop-main-api:den-rollback-20261222-2005",
      image: "sha256:apiimage",
    });
    fs.rmSync(stateDir, { recursive: true, force: true });
  });
});
