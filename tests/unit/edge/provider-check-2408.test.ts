import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  checkWrittenRouteFile,
  providerErrorLine,
  type ProviderCheckDeps,
} from "../../../src/edge/provider-check.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

function state(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-2408-pc-"));
  dirs.push(d);
  fs.mkdirSync(path.join(d, "dynamic"));
  fs.writeFileSync(path.join(d, "dynamic", "stack-a.yml"), "x");
  return d;
}

const deps = (log: string | null): ProviderCheckDeps => {
  let t = 0;
  return { logs: () => log, wait: (ms) => void (t += ms), now: () => t };
};

const ERR =
  'time=1 level=error msg="Cannot decode the configuration" providerName=file filename=stack-a.yml';

describe("ask Traefik after a route file is written (issue 2408)", () => {
  it("moves the new file to rejected/ and names its code on a file provider error", () => {
    const d = state();
    expect(() =>
      checkWrittenRouteFile(
        { stateDir: d, container: "c", file: "stack-a.yml" },
        deps(ERR),
      ),
    ).toThrow(expect.objectContaining({ code: "stack_routes.traefik_error" }));
    expect(fs.readdirSync(path.join(d, "dynamic"))).toEqual([]);
    expect(fs.readdirSync(path.join(d, "rejected"))).toEqual(["stack-a.yml"]);
  });

  it("leaves the file when the log is clean or the edge is not running", () => {
    for (const log of ["", null]) {
      const d = state();
      checkWrittenRouteFile(
        { stateDir: d, container: "c", file: "stack-a.yml" },
        deps(log),
      );
      expect(fs.readdirSync(path.join(d, "dynamic"))).toEqual(["stack-a.yml"]);
    }
  });

  it("returns at once, well under the cap, when the route answers", () => {
    const d = state();
    let waits = 0;
    const clock = { t: 0 };
    checkWrittenRouteFile(
      { stateDir: d, container: "c", file: "stack-a.yml", loaded: () => true },
      {
        logs: () => "",
        wait: (ms) => void ((waits += 1), (clock.t += ms)),
        now: () => clock.t,
      },
    );
    expect(waits).toBe(0);
    expect(clock.t).toBeLessThan(3000);
  });

  it("waits to the cap, no more, when it never answers", () => {
    const d = state();
    const clock = { t: 0 };
    checkWrittenRouteFile(
      { stateDir: d, container: "c", file: "stack-a.yml", loaded: () => false },
      {
        logs: () => "",
        wait: (ms) => void (clock.t += ms),
        now: () => clock.t,
      },
    );
    expect(clock.t).toBeGreaterThanOrEqual(3000);
    expect(clock.t).toBeLessThan(3500);
  });

  it("ignores an error that names another file or another provider", () => {
    expect(
      providerErrorLine(ERR.replace("stack-a", "stack-b"), "stack-a.yml"),
    ).toBeNull();
    expect(
      providerErrorLine("level=error providerName=docker", "stack-a.yml"),
    ).toBeNull();
  });
});
