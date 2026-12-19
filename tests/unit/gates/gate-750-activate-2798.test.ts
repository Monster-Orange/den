import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";

function node<T>(js: string): T {
  const r = spawnSync("node", ["--input-type=module", "-e", js], {
    timeout: 90_000,
    killSignal: "SIGKILL",
    cwd: process.cwd(),
    encoding: "utf-8",
  });
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout) as T;
}

interface Sample {
  ms: number;
  code?: number;
}

const judge = (code: number, ms: number, controls: Sample[]) =>
  node<{ pass: boolean; why: string }>(`
    const j = await import("./gate/lib/activate-watch.mjs");
    process.stdout.write(JSON.stringify(j.judgeActivate(
      ${JSON.stringify({ code, ms, controls })})));
  `);

describe("issue 2798: how check 750 judges workspace activate", () => {
  const ok = (ms: number) => ({ ms, code: 0 });

  it("passes a fast activate without a control", () => {
    expect(judge(0, 1500, [])).toEqual({ pass: true, why: "fast" });
    expect(judge(0, 60000, [])).toEqual({ pass: true, why: "fast" });
  });

  it("passes a slow activate only when the control was slow too", () => {
    expect(judge(0, 64000, [ok(14000), ok(12000), ok(900)])).toEqual({
      pass: true,
      why: "slow_machine",
    });
  });

  it("fails a slow activate beside a normal control", () => {
    expect(judge(0, 64000, [ok(900), ok(30000), ok(1100)])).toEqual({
      pass: false,
      why: "slow_activate",
    });
  });

  it("fails an activate that never finished, however slow the control", () => {
    expect(judge(143, 180100, [ok(40000)])).toEqual({
      pass: false,
      why: "never_finished",
    });
  });

  it("fails a slow activate with no control reading", () => {
    expect(judge(0, 64000, [])).toEqual({ pass: false, why: "no_control" });
    expect(judge(0, 64000, [{ ms: 300, code: 1 }, { ms: 500 }])).toEqual({
      pass: false,
      why: "no_control",
    });
  });

  it("counts a control still running past the limit as slow", () => {
    expect(judge(0, 64000, [{ ms: 25000 }])).toEqual({
      pass: true,
      why: "slow_machine",
    });
  });

  it("fails an activate that exits with an error", () => {
    expect(judge(1, 900, [])).toEqual({
      pass: false,
      why: "activate_failed",
    });
  });
});

interface Watched {
  during: {
    controls: Sample[];
    health: { ms: number; status?: number }[];
    load: number[];
  };
}

describe("issue 2798: the control runs while the gate is blocked", () => {
  const run = node<Watched>(`
    const fs = await import("fs");
    const os = await import("os");
    const path = await import("path");
    const http = await import("http");
    const { spawnSync, spawn } = await import("child_process");
    const w = await import("./gate/lib/activate-watch.mjs");
    const bed = fs.mkdtempSync(path.join(os.tmpdir(), "g750-"));
    fs.mkdirSync(path.join(bed, "bin"));
    fs.writeFileSync(path.join(bed, "bin", "den-gate"),
      "#!/bin/sh\\nsleep 0.1\\n", { mode: 0o755 });
    const server = spawn("node", ["-e",
      "const s=require('http').createServer((q,r)=>r.end('{}'));" +
      "s.listen(0,'127.0.0.1',()=>console.log(s.address().port))"]);
    const port = await new Promise((ok) =>
      server.stdout.once("data", (d) => ok(String(d).trim())));
    const watch = w.startWatch({ bed, env: process.env,
      base: "http://127.0.0.1:" + port });
    const from = Date.now();
    spawnSync("sleep", ["3"]);
    const during = watch.stop(from);
    server.kill();
    fs.rmSync(bed, { recursive: true, force: true });
    process.stdout.write(JSON.stringify({ during }));
  `);

  it("times the control and the health reply in another process", () => {
    expect(
      run.during.controls.filter((c) => c.code === 0).length,
    ).toBeGreaterThan(0);
    expect(
      run.during.health.filter((h) => h.status === 200).length,
    ).toBeGreaterThan(0);
    expect(run.during.load).toHaveLength(3);
  });
});

interface Leg {
  limit: number;
  out: { fail?: string; activate: { why: string; code: number } };
  rows: { ok: boolean | null; detail: string }[];
}

const leg = (code: number) =>
  node<Leg>(`
    const g = await import("./gate/750.mjs");
    let limit = 0;
    const d2 = {
      o: {},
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
      cli: (args, opt) => {
        if (args[1] !== "activate") return { code: 0, all: "" };
        limit = opt?.timeout ?? 0;
        return { code: ${code}, all: "" };
      },
      agent: () => ({ start() {}, running: async () => 1 }),
    };
    const ctx = { den2: async () => d2, log() {}, sleep: async () => {} };
    const out = await g.hubLeg(ctx);
    process.stdout.write(JSON.stringify({ limit, out, rows: g.hubRows(out) }));
  `);

describe("issue 2798: check 750 prints what it saw of activate", () => {
  it("gives activate 180 s and prints it on a pass", () => {
    const run = leg(0);
    expect(run.limit).toBe(180000);
    expect(run.out.activate.why).toBe("fast");
    expect(run.rows).toHaveLength(5);
    for (const r of run.rows) expect(r.detail).toContain("why=fast");
  });

  it("fails every real Hub clause and prints it", () => {
    const run = leg(1);
    expect(run.out.fail).toBe("project");
    for (const r of run.rows) {
      expect(r.ok).toBe(false);
      expect(r.detail).toContain("why=activate_failed");
    }
  });
});

describe("issue 2798: a slow activate that exits 0 still fails check 750", () => {
  const run = node<Leg>(`
    const fs = await import("fs");
    const os = await import("os");
    const path = await import("path");
    const g = await import("./gate/750.mjs");
    const bed = fs.mkdtempSync(path.join(os.tmpdir(), "g750-"));
    fs.mkdirSync(path.join(bed, "bin"));
    fs.writeFileSync(path.join(bed, "bin", "den-gate"),
      "#!/bin/sh\\nsleep 0.1\\n", { mode: 0o755 });
    const real = Date.now;
    const d2 = {
      o: { bed, env: process.env, base: "http://127.0.0.1:1" },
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
      cli: (args) => {
        if (args[1] === "activate") {
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3000);
          Date.now = () => real() + 61000;
        }
        return { code: 0, all: "" };
      },
      agent: () => ({ start() {}, running: async () => 1 }),
    };
    const ctx = { den2: async () => d2, log() {}, sleep: async () => {} };
    const out = await g.hubLeg(ctx);
    Date.now = real;
    fs.rmSync(bed, { recursive: true, force: true });
    process.stdout.write(
      JSON.stringify({ limit: 0, out, rows: g.hubRows(out) }));
  `);

  it("fails the leg on the verdict, not the exit code", () => {
    expect(run.out.activate.code).toBe(0);
    expect(run.out.activate.why).toBe("slow_activate");
    expect(run.out.fail).toBe("project");
    for (const r of run.rows) expect(r.ok).toBe(false);
  });
});
