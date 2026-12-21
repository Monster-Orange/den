import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { setAsideRejectedRoutes } from "../../../src/edge/rejected-routes.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

const GOOD =
  "http:\n  routers:\n    a:\n      rule: Host(`a.x.localhost`)\n      service: s\n  services:\n    s:\n      loadBalancer:\n        servers:\n          - url: http://h:1\n";

function state(files: Record<string, string>): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-2408-aside-"));
  dirs.push(d);
  fs.mkdirSync(path.join(d, "dynamic"));
  for (const [f, t] of Object.entries(files))
    fs.writeFileSync(path.join(d, "dynamic", f), t);
  return d;
}

describe("a bad stack route file never stays beside the good ones (issue 2408)", () => {
  it("moves it out of the edge's folder and leaves the others", () => {
    const d = state({
      "stack-bad.yml": "http:\n  routers: {}\n  services: {}\n",
      "stack-broken.yml": "http: [unclosed\n",
      "stack-good.yml": GOOD,
    });
    const out = setAsideRejectedRoutes(d);
    expect(out).toEqual([
      { file: "stack-bad.yml", code: "stack_routes.no_routers" },
      { file: "stack-broken.yml", code: "stack_routes.unparsable" },
    ]);
    expect(fs.readdirSync(path.join(d, "dynamic"))).toEqual(["stack-good.yml"]);
    expect(fs.readdirSync(path.join(d, "rejected")).sort()).toEqual([
      "stack-bad.yml",
      "stack-broken.yml",
    ]);
  });

  it("does nothing when every file is good", () => {
    const d = state({ "stack-good.yml": GOOD });
    expect(setAsideRejectedRoutes(d)).toEqual([]);
    expect(fs.existsSync(path.join(d, "rejected"))).toBe(false);
  });
});

import {
  listRejectedRoutes,
  setAsideBeforeWrite,
} from "../../../src/edge/rejected-routes.js";

describe("what was set aside is named (issue 2408)", () => {
  it("lists rejected/ files with their code", () => {
    const d = state({
      "stack-bad.yml": "http:\n  routers: {}\n  services: {}\n",
    });
    setAsideRejectedRoutes(d);
    expect(listRejectedRoutes(d)).toEqual([
      { file: "stack-bad.yml", code: "stack_routes.no_routers" },
    ]);
  });

  it("stack up of the stack whose own file was bad fails with the code", () => {
    const d = state({
      "stack-bad.yml": "http:\n  routers: {}\n  services: {}\n",
    });
    expect(() => setAsideBeforeWrite(d, "bad", "stack-bad.yml")).toThrow(
      /stack_routes\.no_routers/,
    );
    expect(() => setAsideBeforeWrite(d, "bad", "stack-bad.yml")).not.toThrow();
  });
});

import { clearRejected } from "../../../src/edge/rejected-routes.js";

describe("a healthy stack leaves no rejected entry (issue 2408)", () => {
  it("clearRejected drops the old set-aside file of that stack only", () => {
    const d = state({
      "stack-bad.yml": "http:\n  routers: {}\n  services: {}\n",
      "stack-other.yml": "http:\n  routers: {}\n  services: {}\n",
    });
    setAsideRejectedRoutes(d);
    clearRejected(d, "stack-bad.yml");
    expect(listRejectedRoutes(d).map((r) => r.file)).toEqual([
      "stack-other.yml",
    ]);
  });
});
