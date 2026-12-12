import { afterEach, describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { EDGE_LIVE_DIR } from "../../../src/edge/render.js";
import {
  LIVE_SYNC_SCRIPT,
  NO_LIVE_FOLDER,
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

describe("an edge Den does not manage is never copied into (issue 2408)", () => {
  it("syncEdgeRoutes skips it without running docker", () => {
    const edge = { managed: false, org: "x", stateDir: "/none" } as never;
    expect(syncEdgeRoutes(edge)).toBe("unmanaged");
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
      { input },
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
