import { afterEach, describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { EDGE_LIVE_DIR } from "../../../src/edge/render.js";
import {
  LIVE_SYNC_SCRIPT,
  NO_LIVE_FOLDER,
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

type Call = { args: string[]; input?: Buffer | string };

function fake(codes: { exec: number; running: string }) {
  const calls: Call[] = [];
  return {
    calls,
    exec: (_cmd: string, args: string[], o?: { input?: Buffer | string }) => {
      calls.push({ args, input: o?.input });
      return args[0] === "exec"
        ? { code: codes.exec, out: "", err: "boom" }
        : { code: 0, out: codes.running, err: "" };
    },
  };
}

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
    expect(f.calls[0].args.slice(0, 4)).toEqual(["exec", "-i", "edge-c", "sh"]);
    expect(f.calls[0].args).toContain(LIVE_SYNC_SCRIPT);
    expect((f.calls[0].input as Buffer).length).toBeGreaterThan(0);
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
    const args = f.calls[0].args;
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
      return args[0] === "exec"
        ? { code: NO_LIVE_FOLDER, out: "", err: "" }
        : { code: 0, out: "true", err: "" };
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
