import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";

interface Leg {
  ms: number;
  logs: string[];
  out: { fail?: string; skip?: string };
}

function leg(runMs: number, heldUp = true): Leg {
  const js = `
    const fs = await import("fs");
    const os = await import("os");
    const path = await import("path");
    const g = await import("./gate/750.mjs");
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "g750-"));
    const logs = [];
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const agent = (id) => ({
      start() {},
      running: async () => {
        await wait(${runMs});
        return id === "g750-held" && !${heldUp} ? null : ${runMs};
      },
    });
    const d2 = {
      o: { denHome: home },
      hubs: {
        a: {
          url: "https://hub.example.test",
          companies: ["gate-750-x"],
          group() {},
          groupSend() {},
          groupThread() {},
        },
      },
      hubConnect: async () => ({ ok: true }),
      cli: () => ({ code: 0, all: "" }),
      agent,
    };
    const ctx = {
      den2: async () => d2,
      log: (s) => logs.push(String(s)),
      sleep: wait,
    };
    const t0 = Date.now();
    const out = await g.hubLeg(ctx);
    const ms = Date.now() - t0;
    fs.rmSync(home, { recursive: true, force: true });
    process.stdout.write(JSON.stringify({ ms, logs, out }));
  `;
  const r = spawnSync("node", ["--input-type=module", "-e", js], {
    timeout: 90_000,
    killSignal: "SIGKILL",
    cwd: process.cwd(),
    encoding: "utf-8",
  });
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout) as Leg;
}

describe("issue 2732: check 750's setup names its slow step", () => {
  it("logs each hub leg step with its time in ms", () => {
    const { logs, out } = leg(50);
    expect(out.skip).toBe("needs-stub-line");
    for (const step of [
      "hub.groups=on",
      "connect",
      "workspace create",
      "workspace activate",
      "agents running",
    ])
      expect(logs.some((l) => l.includes(step) && /\b\d+ ms\b/.test(l))).toBe(
        true,
      );
  });

  it("waits for the lead and held agents together", () => {
    const { ms, out } = leg(1000);
    expect(out.skip).toBe("needs-stub-line");
    expect(ms).toBeLessThan(1700);
  });

  it("still fails the leg when either agent never runs", () => {
    const { out } = leg(50, false);
    expect(out.fail).toBe("agents");
  });
});

interface Setup {
  logs: string[];
  s: { hubLeg?: { held?: { state?: string }; auto?: { found?: boolean } } };
  timeoutMs: number;
}

function fullSetup(): Setup {
  const js = `
    const fs = await import("fs");
    const os = await import("os");
    const path = await import("path");
    const g = await import("./gate/750.mjs");
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "g750-"));
    const logs = [];
    const SLUG = "g750-check";
    const groups = JSON.stringify({
      state: "ok",
      groups: [{ slug: SLUG, compose: null, members: [] }],
    });
    const cli = (args) =>
      args[0] === "hub"
        ? { code: 0, out: groups, all: groups }
        : args.length === 2 && args[0] === "config" && !args[1].includes("=")
          ? { code: 0, out: "auto", all: "auto" }
          : { code: 0, out: "", all: "" };
    const agent = (id) => ({
      start() {},
      running: async () => 5,
      line() {},
      restart: async () => {},
      hubIdentity: async () => ({ install: "i-" + id, agentKey: "k-" + id }),
    });
    const d2 = {
      o: { denHome: home },
      hubs: {
        a: {
          url: "https://hub.example.test",
          companies: ["gate-750-x"],
          group: async () => ({}),
          groupSend: async () => ({ thread: "t1" }),
          groupThread: async () => [
            { address: SLUG + "/held", state: "held", reason: "r" },
          ],
          requests: async () => 0,
        },
      },
      hubConnect: async () => ({ ok: true }),
      cli,
      agent,
      api: async () => ({
        sessions: [{ agent: "g750-held", mcpFailed: ["hub"] }],
      }),
    };
    const ctx = {
      agent,
      cli,
      den2: async () => d2,
      log: (s) => logs.push(String(s)),
      sleep: async () => {},
    };
    const s = await g.setup(ctx);
    fs.rmSync(home, { recursive: true, force: true });
    process.stdout.write(JSON.stringify({ logs, s, timeoutMs: g.timeoutMs }));
  `;
  const r = spawnSync("node", ["--input-type=module", "-e", js], {
    timeout: 90_000,
    killSignal: "SIGKILL",
    cwd: process.cwd(),
    encoding: "utf-8",
  });
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout) as Setup;
}

describe("issue 2732: check 750 times every setup step and budgets for its waits", () => {
  const run = fullSetup();

  it("runs the whole leg on the stub", () => {
    expect(run.s.hubLeg?.held?.state).toBe("held");
    expect(run.s.hubLeg?.auto?.found).toBe(true);
  });

  it.each([
    "tester running",
    "bed groups",
    "den2 boot",
    "mcp failed poll",
    "held mark poll",
    "groups off",
    "groups auto",
  ])("logs %s with its time in ms", (step) => {
    expect(
      run.logs.some(
        (l) => l.startsWith("750 ") && l.includes(step) && /\b\d+ ms\b/.test(l),
      ),
    ).toBe(true);
  });

  it("gives setup at least the sum of its declared waits", () => {
    const waits = {
      testerRunning: 20000,
      agentsRunning: 30000,
      hubIdentity: 20000,
      groupsRead: 20000,
      activate: 180000,
      heldRestart: 30000,
      mcpFailedPoll: 20000,
      heldMarkPoll: 60000,
      groupsOffSleeps: 2000 + 2000,
    };
    const sum = Object.values(waits).reduce((a, b) => a + b, 0);
    expect(sum).toBe(384000);
    expect(run.timeoutMs).toBeGreaterThanOrEqual(sum);
  });
});
