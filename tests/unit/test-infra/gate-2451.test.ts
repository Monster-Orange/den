import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { tempDirs } from "../../temp-dirs";

const ROOT = path.resolve(__dirname, "../../..");
const tmp = tempDirs();

type Out = {
  logs: string[];
  docker: string[];
  untilMs: number[];
  shMs: number[];
  releases: number;
  result?: { claimAfter?: { held: boolean } };
  rows?: { ok: boolean | null; detail?: string }[];
  timeoutMs: number;
  error?: string;
};

function bed(body: string): Out {
  const dir = tmp("g2451-");
  const calls = path.join(dir, "docker.log");
  for (const d of ["path", "bed/bin", "bed/config", "home"])
    fs.mkdirSync(path.join(dir, d), { recursive: true });
  const script = (file: string, text: string) =>
    fs.writeFileSync(path.join(dir, file), `#!/bin/sh\n${text}\n`, {
      mode: 0o755,
    });
  script(
    "path/docker",
    `echo "$*" >> '${calls}'\ncase "$*" in *name=^gate2451-edge*) echo edge1 ;; esac`,
  );
  script("bed/bin/den-gate", "exit 0");
  fs.writeFileSync(path.join(dir, "bed/config/den-gate.yml"), "");
  const js = `
    const fs = await import("node:fs");
    const g = await import("./gate/2451.mjs");
    const dir = ${JSON.stringify(dir)};
    const seen = { logs: [], untilMs: [], shMs: [], releases: 0, held: false };
    const asker = {
      start: () => ({ code: 0 }), running: async () => 1, state: () => "running",
      stop: () => {}, typed: () => [],
      sh: async (_c, ms) => { seen.shMs.push(ms); return { status: 0 }; },
    };
    const d = {
      o: { bed: dir + "/bed", env: process.env, productName: "den-gate", denHome: dir + "/home" },
      cli: (args) => {
        if (args[0] === "stack") {
          seen.releases += 1;
          return { code: 0, all: seen.held ? "\\u2713 gate2451-shop" : "gate2451-shop: none" };
        }
        return { code: 0, out: JSON.stringify({ path: dir }), all: "" };
      },
      until: async (f, ms) => { seen.untilMs.push(ms); return (await f()) ? 1 : null; },
      agent: () => asker,
      signedIn: async () => { throw new Error("no browser"); },
      fetch: async () => ({ status: 200, body: {} }),
      close: async () => {},
    };
    const ctx = { den2: async () => d, log: (l) => seen.logs.push(l) };
    const out = { timeoutMs: g.timeoutMs };
    try { ${body} } catch (e) { out.error = String(e?.stack ?? e); }
    const docker = fs.existsSync(${JSON.stringify(calls)})
      ? fs.readFileSync(${JSON.stringify(calls)}, "utf8").trim().split("\\n")
      : [];
    console.log(JSON.stringify({ ...seen, ...out, docker }));`;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", js], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 60_000,
    env: {
      ...process.env,
      PATH: `${path.join(dir, "path")}:${process.env.PATH}`,
    },
  });
  if (r.status !== 0) throw new Error(r.stderr || `exit ${r.status}`);
  const out = JSON.parse(r.stdout.trim().split("\n").pop()!) as Out;
  if (out.error) throw new Error(out.error);
  return out;
}

const at = (calls: string[], start: string) =>
  calls.findIndex((c) => c.startsWith(start));

describe("gate/2451: a slow or cut-off run shows where it stopped and leaves nothing", () => {
  it("teardown after a cut-off setup removes the edge, then the networks and the volume", () => {
    const { docker } = bed(`await g.teardown(ctx, undefined);`);
    const container = at(docker, "rm -f edge1");
    const network = at(docker, "network rm gate2451-edge");
    const volume = at(docker, "volume rm gate2451-edge-live");
    expect(container).toBeGreaterThanOrEqual(0);
    expect(network).toBeGreaterThan(container);
    expect(volume).toBeGreaterThan(network);
  });

  it("setup clears what an earlier run left and logs what stack release said", () => {
    const out = bed(`await g.setup(ctx);`);
    expect(at(out.docker, "rm -f edge1")).toBeGreaterThanOrEqual(0);
    expect(out.logs.some((l) => l.includes("gate2451-shop: none"))).toBe(true);
  });

  it("logs each step's time, keeps every step's limits inside the module's, and releases after the last stop", () => {
    const out = bed(`
      const s = await g.setup(ctx);
      seen.held = true;
      out.result = await g.run(ctx, s);
      out.rows = g.expect(out.result);
    `);
    for (const door of ["cli", "tools"])
      for (const step of ["up", "restart", "down"])
        expect([
          door,
          step,
          out.logs.some((l) => new RegExp(`${door}/${step} \\d+ms`).test(l)),
        ]).toEqual([door, step, true]);
    const perStep = Math.max(...out.shMs);
    expect(perStep).toBeLessThanOrEqual(90000);
    expect(12 * perStep).toBeLessThan(out.timeoutMs);
    expect(out.releases).toBe(2);
    expect(out.result?.claimAfter?.held).toBe(true);
  });

  it("names the failing steps first, and a claim left after the last stop fails its clause", () => {
    const step = (waitedMs: number | null, startedAt: string) => ({
      code: 0,
      waitedMs,
      api: true,
      worker: true,
      cache: true,
      workerStarted: startedAt,
      cacheStarted: "c",
    });
    const good = {
      steps: {
        up: step(1, "a"),
        restart: step(1, "b"),
        down: { code: 0, waitedMs: 1, api: false, worker: false, cache: false },
      },
    };
    const stuck = {
      steps: { ...good.steps, restart: step(null, "a") },
    };
    const out = bed(`
      out.rows = g.expect(${JSON.stringify({ cli: stuck, tools: good, claimAfter: { code: 0, held: true }, agentStart: 0 })});
    `);
    const detail = out.rows?.[1]?.detail ?? "";
    expect(detail.startsWith('{"failed":["restart"]')).toBe(true);
    expect(out.rows?.[2]?.ok).toBe(false);
  });

  it("counts the claim as gone only when the release worked and freed nothing", () => {
    const step = {
      code: 0,
      waitedMs: 1,
      api: true,
      worker: true,
      cache: true,
      workerStarted: "a",
      cacheStarted: "c",
    };
    const tools = {
      steps: {
        up: step,
        restart: { ...step, workerStarted: "b" },
        down: { code: 0, waitedMs: 1, api: false, worker: false, cache: false },
      },
    };
    const clause = (claimAfter: { code: number; held: boolean }) =>
      bed(`
        out.rows = g.expect(${JSON.stringify({ cli: tools, tools, claimAfter, agentStart: 0 })});
      `).rows?.[2]?.ok;
    expect(clause({ code: 0, held: false })).toBe(true);
    expect(clause({ code: 1, held: false })).toBe(false);
  });
});
