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
