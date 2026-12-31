import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { tempDirs } from "../../temp-dirs";

const ROOT = path.resolve(__dirname, "../../..");
const SIGN_IN_MS = 700;
const STALL_MS = 6000;
const tmp = tempDirs();

interface Said {
  asked: string[];
  error?: string;
  signInMs?: number;
  coldMs?: number;
  coldProbe?: { ms: number; status: number };
  ok?: (boolean | null)[];
}

interface Standin {
  listMs: number;
  blockMs?: number;
  status?: number;
  stallMs?: number;
}

function fakeDen(): string {
  const d = path.join(tmp("g1668-"), "in", "den");
  const home = path.join(d, "cwd", "abc123", "h");
  fs.mkdirSync(path.join(home, "agents"), { recursive: true });
  fs.mkdirSync(path.join(d, "stub"));
  fs.writeFileSync(
    path.join(home, "agents", "g1668-template.json"),
    JSON.stringify({ id: "g1668-template", resumeToken: "t-mine" }),
  );
  return d;
}

function check(o: Standin): Said {
  const d = fakeDen();
  const js = `
    const fs = (await import("fs")).default;
    const { syncBuiltinESMExports } = await import("module");
    const g = await import("./gate/1668.mjs");
    const o = ${JSON.stringify(o)};
    const D = ${JSON.stringify(d)};
    const asked = [];
    let seededAt = null;
    const write = fs.writeFileSync;
    fs.writeFileSync = (f, data, opts) => {
      if (!String(f).startsWith(D + "/stub/")) return write(f, data, opts);
      if (seededAt === null) asked.push("seed");
      seededAt = Date.now();
      return write(f, "", opts);
    };
    fs.statfsSync = () => ({ bavail: 0, bsize: 4096 });
    syncBuiltinESMExports();
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const spin = (ms) => { const end = Date.now() + ms; while (Date.now() < end); };
    const sessions = Array.from({ length: g.SEED_AGENTS }, (_, i) => ({
      agent: "g1668-a" + String(i + 1).padStart(3, "0"), helpers: { total: 1 } }));
    let session = false;
    let held = null;
    const d2 = {
      o: { denHome: D + "/cwd/abc123/h" },
      agent: () => ({ start() {}, running: async () => 5, stop() {}, state: () => null }),
      transcriptPath: () => D + "/stub/template.jsonl",
      readBed: async () => JSON.stringify({ cwd: D + "/cwd", resumeToken: "t-mine" }),
      close: async () => {},
      fetch: async (p) => {
        asked.push(p);
        if (!session) { spin(${SIGN_IN_MS}); await sleep(1); session = true; }
        if (seededAt !== null) await sleep(Math.max(0, seededAt + (o.stallMs ?? 0) - Date.now()));
        if (p === "/api/sessions") {
          if (o.blockMs) held ??= sleep(o.blockMs);
          await sleep(o.listMs);
          return { status: 200, body: { sessions } };
        }
        await held;
        return { status: o.status ?? 200, body: {} };
      },
    };
    const ctx = {
      den2: async () => d2,
      sleep: (ms) => sleep(Math.min(ms, 50)),
      evidence: (n) => D + "/" + n,
    };
    const s = await g.setup(ctx);
    const r = await g.run(ctx, s);
    const ok = r.error ? undefined : g.judge(r).map((x) => x.ok);
    console.log(JSON.stringify({ asked, error: r.error, signInMs: r.signInMs, coldMs: r.coldMs, coldProbe: r.coldProbe, ok }));`;
  const p = spawnSync(process.execPath, ["--input-type=module", "-e", js], {
    cwd: ROOT,
    encoding: "utf-8",
    timeout: 60_000,
  });
  if (p.status !== 0) throw new Error(p.stderr || `exit ${p.status}`);
  return JSON.parse(p.stdout.trim().split("\n").pop()!) as Said;
}

describe("gate/1668: the cold list is timed without the check's own sign-in", () => {
  it("signs in before the seed with a call that lists no agents, and times only the list and the probe", () => {
    const r = check({ listMs: 100 });
    expect(r.asked.slice(0, 4)).toEqual([
      "/api/server-info",
      "seed",
      "/api/sessions",
      "/api/server-info",
    ]);
    expect(r.signInMs).toBeGreaterThanOrEqual(SIGN_IN_MS);
    expect(r.coldMs).toBeLessThan(SIGN_IN_MS);
    expect(r.coldProbe!.ms).toBeLessThan(SIGN_IN_MS);
  });

  it("a server that stalls right after the seed FAILs both cold rows", () => {
    const r = check({ listMs: 100, stallMs: STALL_MS });
    expect(r.coldMs).toBeGreaterThanOrEqual(STALL_MS - 100);
    expect([r.ok![1], r.ok![3]]).toEqual([false, false]);
  });

  it("a server that is slow itself still shows its full time", () => {
    const r = check({ listMs: 1600, blockMs: 400 });
    expect(r.coldMs).toBeGreaterThanOrEqual(1590);
    expect(r.coldProbe!.ms).toBeGreaterThan(300);
  });

  it("a sign-in that fails is an error, never a time, and nothing is seeded", () => {
    const r = check({ listMs: 1, status: 401 });
    expect(r.error).toBeDefined();
    expect(r.coldMs).toBeUndefined();
    expect(r.asked).toEqual(["/api/server-info"]);
  });
});
