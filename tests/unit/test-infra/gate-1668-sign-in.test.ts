import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as path from "path";

const ROOT = path.resolve(__dirname, "../../..");
const SIGN_IN_MS = 700;

interface Cold {
  asked: string[];
  coldMs?: number;
  coldStatus?: number;
  coldProbe?: { ms: number; status: number };
  signInMs?: number;
  error?: string;
}

function cold(o: { listMs: number; blockMs?: number; status?: number }): Cold {
  const js = `
    const g = await import("./gate/1668.mjs");
    const o = ${JSON.stringify(o)};
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const spin = (ms) => { const end = Date.now() + ms; while (Date.now() < end); };
    const asked = [];
    let session = false;
    let held = Promise.resolve();
    const d2 = { fetch: async (p) => {
      asked.push(p);
      if (!session) { spin(${SIGN_IN_MS}); await sleep(1); session = true; }
      if (p === "/api/sessions") {
        if (o.blockMs) held = sleep(o.blockMs);
        await sleep(o.listMs);
        return { status: 200, body: { sessions: [] } };
      }
      await held;
      return { status: o.status ?? 200, body: {} };
    } };
    const { cold, ...times } = await g.coldCase(d2, sleep);
    console.log(JSON.stringify({ ...times, asked }));`;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", js], {
    cwd: ROOT,
    encoding: "utf-8",
    timeout: 30_000,
  });
  if (r.status !== 0) throw new Error(r.stderr || `exit ${r.status}`);
  return JSON.parse(r.stdout.trim().split("\n").pop()!) as Cold;
}

describe("gate/1668: the cold list is timed without the check's own sign-in", () => {
  it("signs in first with a call that lists no agents, and times only the list and the probe", () => {
    const r = cold({ listMs: 100 });
    expect(r.asked).toEqual([
      "/api/server-info",
      "/api/sessions",
      "/api/server-info",
    ]);
    expect(r.signInMs).toBeGreaterThanOrEqual(SIGN_IN_MS);
    expect(r.coldMs).toBeLessThan(SIGN_IN_MS);
    expect(r.coldProbe!.ms).toBeLessThan(SIGN_IN_MS);
  });

  it("a server that is slow itself still shows its full time", () => {
    const r = cold({ listMs: 1600, blockMs: 400 });
    expect(r.coldMs).toBeGreaterThanOrEqual(1590);
    expect(r.coldProbe!.ms).toBeGreaterThan(300);
  });

  it("a sign-in that fails is an error, never a time", () => {
    const r = cold({ listMs: 1, status: 401 });
    expect(r.error).toContain("could not sign in (status 401)");
    expect(r.coldMs).toBeUndefined();
    expect(r.asked).toEqual(["/api/server-info"]);
  });
});
