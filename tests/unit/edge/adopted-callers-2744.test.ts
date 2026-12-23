import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { ADOPTED_FILE } from "../../../src/edge/adopted-guard.js";
import { setAsideRejectedRoutes } from "../../../src/edge/rejected-routes.js";
import { syncEdgeProof } from "../../../src/edge/runtime.js";
import { writeStackRoutes } from "../../../src/projects/stacks/route-write.js";
import { stackDown } from "../../../src/projects/stacks/runtime.js";
import type { EdgeConfig } from "../../../src/edge/types.js";
import type {
  ResolvedProject,
  StackConfig,
} from "../../../src/projects/stacks/types.js";

let tmp: string;
const edge = () =>
  ({
    org: "acme",
    domain: "acme.localhost",
    aliases: [],
    stateDir: tmp,
  }) as unknown as EdgeConfig;
const stack = {
  name: "webapp",
  repo: "webapp",
  repoPath: "/repo",
  files: [],
  routes: { app: "frontend:3000" },
  generate: [],
  uses: [],
  env: {},
  profiles: [],
} as StackConfig;
const resolved = {
  name: "webapp-main",
  services: { frontend: {} },
} as unknown as ResolvedProject;
const kept = () => fs.readdirSync(path.join(tmp, "dynamic")).sort();

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-callers-"));
  fs.mkdirSync(path.join(tmp, "dynamic"));
  fs.writeFileSync(path.join(tmp, "dynamic", "stack-webapp-main.yml"), "x");
  fs.writeFileSync(path.join(tmp, ADOPTED_FILE), JSON.stringify({ api: 1 }));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("an adopted edge's dynamic folder is left alone (#2744)", () => {
  it("writing a stack's routes stops with edge_adopted.stopped and writes nothing", () => {
    expect(() =>
      writeStackRoutes({ edge: edge(), workspace: "main" }, stack, resolved),
    ).toThrow(expect.objectContaining({ code: "edge_adopted.stopped" }));
    expect(kept()).toEqual(["stack-webapp-main.yml"]);
  });

  it("a stack with no routes does not remove its file either", () => {
    expect(() =>
      writeStackRoutes(
        { edge: edge(), workspace: "main" },
        { ...stack, routes: {} },
        resolved,
      ),
    ).toThrow(expect.objectContaining({ code: "edge_adopted.stopped" }));
    expect(kept()).toEqual(["stack-webapp-main.yml"]);
  });

  it("setting aside rejected routes does not move a file", () => {
    expect(() => setAsideRejectedRoutes(tmp)).toThrow(
      expect.objectContaining({ code: "edge_adopted.stopped" }),
    );
    expect(kept()).toEqual(["stack-webapp-main.yml"]);
  });

  it("stack down does not remove the routes file", () => {
    expect(() =>
      stackDown({ edge: edge(), workspace: "main" } as never, stack),
    ).toThrow(expect.objectContaining({ code: "edge_adopted.stopped" }));
    expect(kept()).toEqual(["stack-webapp-main.yml"]);
  });

  it("the proof sync writes no 000-den.yml", () => {
    const old = path.join(tmp, "dynamic", "000-den.yml");
    fs.writeFileSync(old, "old\n");
    expect(syncEdgeProof(edge(), new Set([8000]))).toBe("no-edge");
    expect(fs.readFileSync(old, "utf8")).toBe("old\n");
    expect(fs.existsSync(path.join(tmp, "dynamic", "edge.yml"))).toBe(false);
  });
});
