import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  beginWatch,
  settleWatches,
  providerErrorLine,
  type ProviderCheckDeps,
} from "../../../src/edge/provider-check.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

function state(files = ["stack-a.yml"]): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-2408-pc-"));
  dirs.push(d);
  fs.mkdirSync(path.join(d, "dynamic"));
  for (const f of files) fs.writeFileSync(path.join(d, "dynamic", f), "x");
  return d;
}

const clock = (log: (t: number) => string | null) => {
  const c = { t: 0, waits: 0 };
  const deps: ProviderCheckDeps = {
    logs: () => log(c.t),
    wait: (ms: number) => void ((c.waits += 1), (c.t += ms)),
    now: () => c.t,
  };
  return { c, deps };
};

const ERR = (f: string) =>
  `time=1 level=error msg="Cannot decode the configuration" providerName=file filename=${f}`;

const watch = (d: string, file: string, probe?: () => boolean | null) =>
  beginWatch({ stateDir: d, container: "c", file, probe });

describe("ask Traefik after a route file is written (issue 2408)", () => {
  it("moves the new file to rejected/ and names its code on a file provider error", () => {
    const d = state();
    const { deps } = clock(() => ERR("stack-a.yml"));
    const [err] = settleWatches([watch(d, "stack-a.yml")], {}, deps);
    expect(err).toEqual(
      expect.objectContaining({ code: "stack_routes.traefik_error" }),
    );
    expect(fs.readdirSync(path.join(d, "dynamic"))).toEqual([]);
    expect(fs.readdirSync(path.join(d, "rejected"))).toEqual(["stack-a.yml"]);
  });

  it("a route that answered BEFORE the write is not proof: the error at 1.5 s still rejects the file", () => {
    const d = state();
    const { deps } = clock((t) => (t >= 1500 ? ERR("stack-a.yml") : ""));
    const w = watch(d, "stack-a.yml", () => true);
    expect(w.answeredBefore).toBe(true);
    const errors = settleWatches([w], {}, deps);
    expect(errors).toHaveLength(1);
    expect(fs.readdirSync(path.join(d, "rejected"))).toEqual(["stack-a.yml"]);
    expect(fs.readdirSync(path.join(d, "dynamic"))).toEqual([]);
  });

  it("a new stack whose route answers after the write returns at once", () => {
    const d = state();
    let n = 0;
    const { c, deps } = clock(() => "");
    const w = watch(d, "stack-a.yml", () => n++ > 0);
    expect(w.answeredBefore).toBe(false);
    expect(settleWatches([w], {}, deps)).toEqual([]);
    expect(c.waits).toBe(0);
    expect(fs.readdirSync(path.join(d, "dynamic"))).toEqual(["stack-a.yml"]);
  });

  it("a route that never answers stops at the cap, no more", () => {
    const d = state();
    const { c, deps } = clock(() => "");
    settleWatches([watch(d, "stack-a.yml", () => false)], {}, deps);
    expect(c.t).toBeGreaterThanOrEqual(3000);
    expect(c.t).toBeLessThan(3500);
  });

  it("N stacks cost one window, and only the bad one is rejected", () => {
    const files = [
      "stack-a.yml",
      "stack-b.yml",
      "stack-c.yml",
      "stack-d.yml",
      "stack-e.yml",
    ];
    const d = state(files);
    const { c, deps } = clock((t) => (t >= 1000 ? ERR("stack-c.yml") : ""));
    const errors = settleWatches(
      files.map((f) => watch(d, f, () => true)),
      {},
      deps,
    );
    expect(errors.map((e) => e.file)).toEqual(["stack-c.yml"]);
    expect(c.t).toBeLessThan(3500);
    expect(fs.readdirSync(path.join(d, "dynamic")).sort()).toEqual(
      files.filter((f) => f !== "stack-c.yml"),
    );
  });

  it("leaves the file when the edge is not running (no log)", () => {
    const d = state();
    const { deps } = clock(() => null);
    expect(settleWatches([watch(d, "stack-a.yml")], {}, deps)).toEqual([]);
    expect(fs.readdirSync(path.join(d, "dynamic"))).toEqual(["stack-a.yml"]);
  });

  it("ignores an error that names another file or another provider", () => {
    expect(providerErrorLine(ERR("stack-b.yml"), "stack-a.yml")).toBeNull();
    expect(
      providerErrorLine("level=error providerName=docker", "stack-a.yml"),
    ).toBeNull();
  });
});
