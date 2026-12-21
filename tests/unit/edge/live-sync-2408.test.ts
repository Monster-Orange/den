import { afterEach, describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { sh } from "../../../src/edge/exec.js";
import { createCopyRetry } from "../../../src/edge/live-sync-timer.js";
import { EDGE_LIVE_DIR } from "../../../src/edge/render.js";
import {
  LIVE_SYNC_SCRIPT,
  NO_LIVE_FOLDER,
  pendingCopy,
  pendingCopyWarnings,
  routeSignature,
  safeSyncRoutes,
  routeFileNames,
  routeFilesTar,
  syncEdgeRoutes,
  syncLiveRoutes,
  withSyncLock,
} from "../../../src/edge/live-sync.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

function state(files: Record<string, string>): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-2408-live-"));
  dirs.push(d);
  fs.mkdirSync(path.join(d, "dynamic"));
  for (const [f, t] of Object.entries(files))
    fs.writeFileSync(path.join(d, "dynamic", f), t);
  return d;
}

const napMs = (ms: number) =>
  void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

type Call = {
  args: string[];
  input?: Buffer | string;
  timeout?: number;
};

function fake(codes: { exec: number; running: string; root?: string }) {
  const calls: Call[] = [];
  return {
    calls,
    exec: (
      _cmd: string,
      args: string[],
      o?: { input?: Buffer | string; timeout?: number },
    ) => {
      calls.push({ args, input: o?.input, timeout: o?.timeout });
      if (args[0] === "exec") return { code: codes.exec, out: "", err: "boom" };
      if (args.includes("--type"))
        return { code: 0, out: codes.root ?? "", err: "" };
      return { code: 0, out: codes.running, err: "" };
    },
  };
}

const execCall = (f: { calls: Call[] }) =>
  f.calls.find((c) => c.args[0] === "exec") as Call;

describe("the route files are copied into the running edge (issue 2408)", () => {
  it("sends every route file from the host as one stream, only yaml files", () => {
    const d = state({ "a.yml": "x", "b.yaml": "y", "notes.txt": "z" });
    const names = routeFilesTar(
      path.join(d, "dynamic"),
      routeFileNames(path.join(d, "dynamic")),
    ).toString("latin1");
    expect(names).toContain("a.yml");
    expect(names).toContain("b.yaml");
    expect(names).not.toContain("notes.txt");
  });

  it("an empty folder sends nothing, so the edge's copy is emptied", () => {
    const d = state({});
    expect(routeFileNames(path.join(d, "dynamic"))).toEqual([]);
  });

  it("runs the sync script inside the named edge with the stream on stdin", () => {
    const d = state({ "a.yml": "x" });
    const f = fake({ exec: 0, running: "true" });
    expect(syncLiveRoutes("edge-c", d, f.exec, 3, () => {})).toBe("synced");
    expect(execCall(f).args.slice(0, 4)).toEqual([
      "exec",
      "-i",
      "edge-c",
      "sh",
    ]);
    expect(execCall(f).args).toContain(LIVE_SYNC_SCRIPT);
    expect((execCall(f).input as Buffer).length).toBeGreaterThan(0);
  });

  it("a stopped edge is reported, never an error: the host files stay for the next edge up", () => {
    const d = state({ "a.yml": "x" });
    const f = fake({ exec: 1, running: "false" });
    expect(syncLiveRoutes("edge-c", d, f.exec, 3, () => {})).toBe(
      "not-running",
    );
    expect(fs.existsSync(path.join(d, "dynamic", "a.yml"))).toBe(true);
  });

  it("a running edge that keeps failing is an error with its code, after the retries", () => {
    const d = state({ "a.yml": "x" });
    const f = fake({ exec: 1, running: "true" });
    expect(() => syncLiveRoutes("edge-c", d, f.exec, 3, () => {})).toThrow(
      expect.objectContaining({ code: "edge_routes.sync_failed" }),
    );
    expect(f.calls.filter((c) => c.args[0] === "exec")).toHaveLength(3);
  });

  it("an unreadable host folder throws, never an empty copy; only a missing folder is empty", () => {
    const d = state({ "a.yml": "x" });
    expect(routeFileNames(path.join(d, "none"))).toEqual([]);
    expect(() => routeFileNames(path.join(d, "dynamic", "a.yml"))).toThrow(
      expect.objectContaining({ code: "ENOTDIR" }),
    );
  });

  it("the script gets the manifest (the file names) and checks it against the stream before deleting", () => {
    const d = state({ "a.yml": "x", "b.yml": "y" });
    const f = fake({ exec: 0, running: "true" });
    syncLiveRoutes("edge-c", d, f.exec, 3, () => {});
    const args = execCall(f).args;
    expect(args.slice(-2)).toEqual(["a.yml", "b.yml"]);
    expect(LIVE_SYNC_SCRIPT.indexOf("tar -x")).toBeLessThan(
      LIVE_SYNC_SCRIPT.indexOf("rm -f"),
    );
    expect(LIVE_SYNC_SCRIPT).toContain("exit 43");
  });

  it("each copy uses its own temp folder in the edge", () => {
    expect(LIVE_SYNC_SCRIPT).toContain("mktemp -d");
    expect(LIVE_SYNC_SCRIPT).not.toContain("rm -rf /tmp/den-route-files\n");
  });

  it("a second copy waits for the first: one lock around reading and applying", () => {
    const d = state({ "a.yml": "x" });
    const order: string[] = [];
    withSyncLock(d, () => {
      order.push("outer");
      expect(() => withSyncLock(d, () => order.push("inner"), 100)).toThrow(
        expect.objectContaining({ code: "edge_routes.sync_busy" }),
      );
    });
    expect(order).toEqual(["outer"]);
    withSyncLock(d, () => order.push("after"));
    expect(order).toEqual(["outer", "after"]);
    expect(fs.existsSync(path.join(d, "live-sync.lock"))).toBe(false);
  });

  it("an edge from before the update (no live folder): old behaviour, said once, no error", () => {
    const d = state({ "a.yml": "x" });
    const said: string[] = [];
    const exec = (_c: string, args: string[]) => {
      if (args[0] === "exec") return { code: NO_LIVE_FOLDER, out: "", err: "" };
      return { code: 0, out: args.includes("--type") ? "" : "true", err: "" };
    };
    expect(
      syncLiveRoutes(
        "edge-c",
        d,
        exec,
        3,
        () => {},
        (l) => said.push(l),
      ),
    ).toBe("old-edge");
    syncLiveRoutes(
      "edge-c",
      d,
      exec,
      3,
      () => {},
      (l) => said.push(l),
    );
    expect(said).toHaveLength(1);
    expect(said[0]).toContain("edge_routes.old_edge");
  });
});

describe("a Den that shares another Den's edge (managed: false) copies too (issue 2408)", () => {
  const shared = (d: string) =>
    ({ managed: false, org: "x", stateDir: d }) as never;

  it("its stack up and stack down reach the live folder: an exec runs when the edge's label is this folder", () => {
    const d = state({ "a.yml": "x" });
    const f = fake({ exec: 0, running: "true", root: d });
    expect(syncEdgeRoutes(shared(d), { exec: f.exec })).toBe("synced");
    expect(f.calls.filter((c) => c.args[0] === "exec")).toHaveLength(1);
  });

  it("an unlabelled edge gets no exec", () => {
    const d = state({ "a.yml": "x" });
    const f = fake({ exec: 0, running: "true" });
    expect(syncEdgeRoutes(shared(d), { exec: f.exec, say: () => {} })).toBe(
      "not-ours",
    );
    expect(f.calls.filter((c) => c.args[0] === "exec")).toHaveLength(0);
  });

  it("an edge labelled with another folder gets no exec", () => {
    const d = state({ "a.yml": "x" });
    const f = fake({ exec: 0, running: "true", root: state({}) });
    expect(syncEdgeRoutes(shared(d), { exec: f.exec, say: () => {} })).toBe(
      "not-ours",
    );
    expect(f.calls.filter((c) => c.args[0] === "exec")).toHaveLength(0);
  });

  it("a managed Den still copies into an unlabelled (older) edge", () => {
    const d = state({ "a.yml": "x" });
    const f = fake({ exec: 0, running: "true" });
    expect(
      syncEdgeRoutes({ org: "x", stateDir: d } as never, { exec: f.exec }),
    ).toBe("synced");
  });

  it("a failed copy from the sharing Den leaves the pending file in the shared folder", () => {
    const d = state({ "a.yml": "x" });
    syncEdgeRoutes(shared(d), {
      exec: fake({ exec: 1, running: "true", root: d }).exec,
      wait: () => {},
      say: () => {},
    });
    expect(pendingCopy(d)?.code).toBe("edge_routes.sync_failed");
  });
});

describe("the copy script run for real against a local folder (issue 2408)", () => {
  function runScript(live: string, names: string[], input: Buffer) {
    return spawnSync(
      "sh",
      [
        "-c",
        LIVE_SYNC_SCRIPT.split(EDGE_LIVE_DIR).join(live),
        "den-sync",
        ...names,
      ],
      { timeout: 90_000, killSignal: "SIGKILL", input },
    );
  }
  function liveWith(files: Record<string, string>): string {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-2408-liveroot-"));
    dirs.push(d);
    for (const [f, t] of Object.entries(files))
      fs.writeFileSync(path.join(d, f), t);
    return d;
  }

  it("a truncated stream changes nothing: every live file is still there", () => {
    const st = state({ "a.yml": "A".repeat(4000), "b.yml": "B".repeat(4000) });
    const dir = path.join(st, "dynamic");
    const names = routeFileNames(dir);
    const tar = routeFilesTar(dir, names);
    const live = liveWith({ "keep.yml": "k", "a.yml": "old" });
    const r = runScript(live, names, tar.subarray(0, 700));
    expect(r.status).not.toBe(0);
    expect(fs.readdirSync(live).sort()).toEqual(["a.yml", "keep.yml"]);
    expect(fs.readFileSync(path.join(live, "a.yml"), "utf8")).toBe("old");
  });

  it("a stream cut inside the last file (every name present, one short) changes nothing", () => {
    const st = state({ "a.yml": "A".repeat(4000), "b.yml": "B".repeat(4000) });
    const dir = path.join(st, "dynamic");
    const names = routeFileNames(dir);
    const tar = routeFilesTar(dir, names);
    const live = liveWith({ "keep.yml": "k" });
    const r = runScript(live, names, tar.subarray(0, 7000));
    expect(r.status).not.toBe(0);
    expect(fs.readdirSync(live)).toEqual(["keep.yml"]);
  });

  it("a stream missing a named file changes nothing", () => {
    const st = state({ "a.yml": "x", "b.yml": "y" });
    const dir = path.join(st, "dynamic");
    const tar = routeFilesTar(dir, ["a.yml"]);
    const live = liveWith({ "keep.yml": "k" });
    const r = runScript(live, ["a.yml", "b.yml"], tar);
    expect(r.status).toBe(43);
    expect(fs.readdirSync(live)).toEqual(["keep.yml"]);
  });

  it("a stream with a file nobody named changes nothing", () => {
    const st = state({ "a.yml": "x", "b.yml": "y" });
    const dir = path.join(st, "dynamic");
    const tar = routeFilesTar(dir, ["a.yml", "b.yml"]);
    const live = liveWith({ "keep.yml": "k" });
    const r = runScript(live, ["a.yml"], tar);
    expect(r.status).toBe(43);
    expect(fs.readdirSync(live)).toEqual(["keep.yml"]);
  });

  it("a good stream copies the new and changed files and removes the ones the host no longer has", () => {
    const st = state({ "a.yml": "new", "b.yml": "y" });
    const dir = path.join(st, "dynamic");
    const names = routeFileNames(dir);
    const live = liveWith({ "a.yml": "old", "gone.yml": "g" });
    const r = runScript(live, names, routeFilesTar(dir, names));
    expect(r.status).toBe(0);
    expect(fs.readdirSync(live).sort()).toEqual(["a.yml", "b.yml"]);
    expect(fs.readFileSync(path.join(live, "a.yml"), "utf8")).toBe("new");
  });

  it("no files on the host empties the copy", () => {
    const live = liveWith({ "gone.yml": "g" });
    const r = runScript(live, [], Buffer.alloc(0));
    expect(r.status).toBe(0);
    expect(fs.readdirSync(live)).toEqual([]);
  });
});

describe("a failed or foreign copy never breaks a start or stop (issue 2408)", () => {
  it("a container labelled with another state folder gets no exec and a distinct result", () => {
    const d = state({ "a.yml": "x" });
    const other = state({});
    const f = fake({ exec: 0, running: "true", root: other });
    const said: string[] = [];
    expect(
      syncLiveRoutes(
        "edge-c",
        d,
        f.exec,
        3,
        () => {},
        (l) => said.push(l),
      ),
    ).toBe("not-ours");
    expect(f.calls.filter((c) => c.args[0] === "exec")).toHaveLength(0);
    expect(said[0]).toContain("edge_routes.not_ours");
  });

  it("a container labelled with this state folder is copied into", () => {
    const d = state({ "a.yml": "x" });
    const f = fake({ exec: 0, running: "true", root: d });
    expect(syncLiveRoutes("edge-c", d, f.exec, 3, () => {})).toBe("synced");
  });

  it("safeSyncRoutes turns a failing copy into a warning with its code, never a throw", () => {
    const d = state({ "a.yml": "x" });
    const f = fake({ exec: 1, running: "true" });
    const said: string[] = [];
    expect(
      safeSyncRoutes("edge-c", d, {
        exec: f.exec,
        wait: () => {},
        say: (l) => said.push(l),
      }),
    ).toBe("failed");
    expect(said[0]).toContain("edge_routes.sync_failed");
  });

  it("safeSyncRoutes turns an unreadable host folder into a warning too", () => {
    const d = state({});
    fs.rmSync(path.join(d, "dynamic"), { recursive: true });
    fs.writeFileSync(path.join(d, "dynamic"), "not a folder");
    const f = fake({ exec: 0, running: "true" });
    const said: string[] = [];
    expect(
      safeSyncRoutes("edge-c", d, { exec: f.exec, say: (l) => said.push(l) }),
    ).toBe("failed");
    expect(f.calls.filter((c) => c.args[0] === "exec")).toHaveLength(0);
  });

  it("every exec has a timeout shorter than the lock's stale limit", () => {
    const d = state({ "a.yml": "x" });
    const f = fake({ exec: 0, running: "true" });
    syncLiveRoutes("edge-c", d, f.exec, 3, () => {});
    const t = f.calls.find((c) => c.args[0] === "exec")?.timeout ?? 0;
    expect(t).toBeGreaterThan(0);
    expect(t).toBeLessThan(60_000);
  });
});

describe("the lock names its holder (issue 2408)", () => {
  it("a lock left by a dead process is taken at once", () => {
    const d = state({});
    fs.writeFileSync(
      path.join(d, "live-sync.lock"),
      JSON.stringify({ pid: 2147483646, token: "dead" }),
    );
    const started = Date.now();
    expect(withSyncLock(d, () => "ran", 5000)).toBe("ran");
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("a lock held by a live process is waited for, then reported busy", () => {
    const d = state({});
    fs.writeFileSync(
      path.join(d, "live-sync.lock"),
      JSON.stringify({ pid: process.pid, token: "other" }),
    );
    expect(() => withSyncLock(d, () => "ran", 150)).toThrow(
      expect.objectContaining({ code: "edge_routes.sync_busy" }),
    );
    expect(fs.existsSync(path.join(d, "live-sync.lock"))).toBe(true);
  });

  it("the finally removes only its own lock: a lock taken over meanwhile stays", () => {
    const d = state({});
    const lock = path.join(d, "live-sync.lock");
    withSyncLock(d, () =>
      fs.writeFileSync(
        lock,
        JSON.stringify({ pid: process.pid, token: "new" }),
      ),
    );
    expect(JSON.parse(fs.readFileSync(lock, "utf8")).token).toBe("new");
  });
});

describe("a failed copy leaves a pending file that a timer retries (issue 2408)", () => {
  const failing = () => fake({ exec: 1, running: "true" });

  it("a failed copy leaves the pending file with its code", () => {
    const d = state({ "a.yml": "x" });
    safeSyncRoutes("edge-c", d, {
      exec: failing().exec,
      wait: () => {},
      say: () => {},
    });
    expect(pendingCopy(d)?.code).toBe("edge_routes.sync_failed");
  });

  it("a later good copy clears it", () => {
    const d = state({ "a.yml": "x" });
    safeSyncRoutes("edge-c", d, {
      exec: failing().exec,
      wait: () => {},
      say: () => {},
    });
    napMs(5);
    safeSyncRoutes("edge-c", d, {
      exec: fake({ exec: 0, running: "true" }).exec,
    });
    expect(pendingCopy(d)).toBeNull();
  });

  it("a copy that is not ours never leaves one", () => {
    const d = state({ "a.yml": "x" });
    const other = state({});
    safeSyncRoutes("edge-c", d, {
      exec: fake({ exec: 0, running: "true", root: other }).exec,
      say: () => {},
    });
    expect(pendingCopy(d)).toBeNull();
  });

  it("the timer runs the copy while the file exists (every 30 s), one at a time", async () => {
    const d = state({ "a.yml": "x" });
    const cfg = { org: "acme", stateDir: d } as never;
    const ran: string[] = [];
    let release: () => void = () => {};
    let clock = 0;
    const retry = createCopyRetry(
      () => cfg,
      (container) =>
        new Promise<void>((r) => {
          ran.push(container);
          release = r;
        }),
      undefined,
      () => clock,
    );
    safeSyncRoutes("edge-c", d, {
      exec: failing().exec,
      wait: () => {},
      say: () => {},
    });
    clock = 100_000;
    const first = retry();
    expect(await retry()).toBe("busy");
    release();
    expect(await first).toBe("started");
    expect(ran).toHaveLength(1);
    clock += 5_000;
    expect(await retry()).toBe("none");
    clock += 30_000;
    const again = retry();
    release();
    expect(await again).toBe("started");
    expect(ran).toHaveLength(2);
  });

  it("a hung docker inspect is a failed copy, not not-running, and has a timeout", () => {
    const d = state({ "a.yml": "x" });
    const calls: (number | undefined)[] = [];
    const exec = (_c: string, args: string[], o?: { timeout?: number }) => {
      calls.push(o?.timeout);
      return args.includes("--type")
        ? { code: 124, out: "", err: "" }
        : { code: 0, out: "", err: "" };
    };
    expect(safeSyncRoutes("edge-c", d, { exec, say: () => {} })).toBe("failed");
    expect(calls[0]).toBeGreaterThan(0);
    expect(pendingCopy(d)?.code).toBe("edge_routes.sync_failed");
  });

  it("a hung running-check after a failed exec is a failed copy too", () => {
    const d = state({ "a.yml": "x" });
    const exec = (_c: string, args: string[]) =>
      args[0] === "exec"
        ? { code: 1, out: "", err: "boom" }
        : args.includes("--type")
          ? { code: 0, out: "", err: "" }
          : { code: 124, out: "", err: "" };
    expect(
      safeSyncRoutes("edge-c", d, { exec, wait: () => {}, say: () => {} }),
    ).toBe("failed");
  });
});

describe("Doctor names a pending copy (issue 2408)", () => {
  it("one warning with the code while the file exists, none after", () => {
    const d = state({ "a.yml": "x" });
    const e = { stateDir: d } as never;
    expect(pendingCopyWarnings(e)).toEqual([]);
    safeSyncRoutes("edge-c", d, {
      exec: fake({ exec: 1, running: "true" }).exec,
      wait: () => {},
      say: () => {},
    });
    const w = pendingCopyWarnings(e);
    expect(w).toHaveLength(1);
    expect(w[0]).toContain("edge_routes.sync_failed");
  });
});

describe("a copy never loses a route to a stopped edge or to a newer pending file (issue 2408)", () => {
  it("a stopped edge leaves a pending file with its own code, and Doctor adds no second warning", () => {
    const d = state({ "a.yml": "x" });
    safeSyncRoutes("edge-c", d, {
      exec: fake({ exec: 1, running: "false" }).exec,
    });
    expect(pendingCopy(d)?.code).toBe("edge_routes.not_running");
    expect(pendingCopyWarnings({ stateDir: d } as never)).toEqual([]);
  });

  it("not-ours and old-edge still clear it", () => {
    const d = state({ "a.yml": "x" });
    safeSyncRoutes("edge-c", d, {
      exec: fake({ exec: 1, running: "false" }).exec,
    });
    safeSyncRoutes("edge-c", d, {
      exec: fake({ exec: 0, running: "true", root: state({}) }).exec,
      say: () => {},
    });
    expect(pendingCopy(d)).toBeNull();
  });

  it("a route changes while the edge is stopped; once it runs, the timer copies it and clears the file", async () => {
    const d = state({ "a.yml": "x" });
    safeSyncRoutes("edge-c", d, {
      exec: fake({ exec: 1, running: "false" }).exec,
    });
    const cfg = { org: "acme", stateDir: d } as never;
    const ran: string[] = [];
    let up = false;
    const retry = createCopyRetry(
      () => cfg,
      async (c, s) => {
        ran.push(c);
        napMs(5);
        safeSyncRoutes(c, s, { exec: fake({ exec: 0, running: "true" }).exec });
      },
      async () => up,
    );
    expect(await retry()).toBe("none");
    expect(ran).toHaveLength(0);
    expect(pendingCopy(d)).not.toBeNull();
    up = true;
    expect(await retry()).toBe("started");
    expect(ran).toHaveLength(1);
    expect(pendingCopy(d)).toBeNull();
  });

  it("a pending file written after this copy read the folder is kept", () => {
    const d = state({ "a.yml": "x" });
    safeSyncRoutes("edge-c", d, {
      exec: fake({ exec: 1, running: "false" }).exec,
    });
    napMs(5);
    const base = fake({ exec: 0, running: "true" });
    const exec = (
      c: string,
      args: string[],
      o?: { input?: Buffer | string; timeout?: number },
    ) => {
      if (args[0] === "exec") {
        napMs(5);
        fs.writeFileSync(
          path.join(d, "live-sync.pending"),
          JSON.stringify({
            at: new Date().toISOString(),
            code: "edge_routes.sync_busy",
          }),
        );
      }
      return base.exec(c, args, o);
    };
    expect(safeSyncRoutes("edge-c", d, { exec })).toBe("synced");
    expect(pendingCopy(d)?.code).toBe("edge_routes.sync_busy");
  });
});

describe("the owner's timer notices a route file nobody copied (issue 2408)", () => {
  it("a file written by something that never copies is picked up, once, by stat alone", async () => {
    const d = state({ "a.yml": "x" });
    const cfg = { org: "acme", stateDir: d } as never;
    const ran: boolean[] = [];
    const retry = createCopyRetry(
      () => cfg,
      async (c, st, label) => {
        ran.push(label);
        safeSyncRoutes(c, st, {
          exec: fake({ exec: 0, running: "true", root: d }).exec,
        });
      },
    );
    expect(await retry()).toBe("started");
    expect(await retry()).toBe("none");
    napMs(5);
    fs.writeFileSync(path.join(d, "dynamic", "stack-hand.yml"), "y");
    expect(await retry()).toBe("started");
    expect(await retry()).toBe("none");
    expect(ran).toHaveLength(2);
  });

  it("a state folder with no route folder is left alone, and nothing is created", async () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-2408-none-"));
    dirs.push(d);
    const ran: string[] = [];
    for (const stateDir of [d, path.join(d, "absent")]) {
      const retry = createCopyRetry(
        () => ({ org: "acme", stateDir }) as never,
        async (c) => void ran.push(c),
      );
      expect(await retry()).toBe("none");
    }
    expect(ran).toEqual([]);
    expect(fs.readdirSync(d)).toEqual([]);
  });

  it("a child that exits without reading its input still reports its own exit code", () => {
    const r = sh("sh", ["-c", `exit ${NO_LIVE_FOLDER}`], {
      input: Buffer.alloc(8 * 1024 * 1024),
    });
    expect(r.code).toBe(NO_LIVE_FOLDER);
  });

  it("a changed size or mtime changes the signature; the same files do not", () => {
    const d = state({ "a.yml": "x" });
    const a = routeSignature(d);
    expect(routeSignature(d)).toBe(a);
    fs.writeFileSync(path.join(d, "dynamic", "a.yml"), "xx");
    expect(routeSignature(d)).not.toBe(a);
  });

  it("a sharing Den's timer passes the label requirement to the child", async () => {
    const d = state({ "a.yml": "x" });
    const seen: boolean[] = [];
    const retry = createCopyRetry(
      () => ({ org: "acme", stateDir: d, managed: false }) as never,
      async (_c, _s, label) => void seen.push(label),
    );
    await retry();
    expect(seen).toEqual([true]);
  });
});
