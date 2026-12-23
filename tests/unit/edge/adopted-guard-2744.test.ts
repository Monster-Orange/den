import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  ADOPTED_FILE,
  EdgeAdoptedError,
  adoptedMark,
  assertNotAdopted,
} from "../../../src/edge/adopted-guard.js";
import { createCopyRetry } from "../../../src/edge/live-sync-timer.js";
import {
  copiedSignature,
  pendingCopy,
  routeSignature,
  safeSyncRoutes,
  syncLiveRoutes,
} from "../../../src/edge/live-sync.js";
import { edgeDown, edgeUp } from "../../../src/edge/runtime.js";
import type { EdgeConfig } from "../../../src/edge/types.js";

let tmp: string;
const mark = (body: string) =>
  fs.writeFileSync(path.join(tmp, ADOPTED_FILE), body);

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-adopted-"));
  fs.mkdirSync(path.join(tmp, "dynamic"));
  fs.writeFileSync(path.join(tmp, "dynamic", "a.yml"), "x");
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const cfg = () =>
  ({ org: "acme", stateDir: tmp, managed: true }) as unknown as EdgeConfig;

function recorder() {
  const calls: string[][] = [];
  return {
    calls,
    exec: (_c: string, args: string[]) => {
      calls.push(args);
      return { code: 0, out: "true", err: "" };
    },
  };
}

describe("the shared edge's marker file (#2744, items 1 and 15)", () => {
  it("is absent when the folder was never adopted", () => {
    expect(adoptedMark(tmp)).toBeNull();
  });

  it("means adopted when the file exists, with a valid body", () => {
    mark(JSON.stringify({ api: 1, container: "x" }));
    expect(adoptedMark(tmp)).toEqual({ damaged: false });
  });

  it("means adopted even when the file is damaged", () => {
    mark("{ not json");
    expect(adoptedMark(tmp)).toEqual({ damaged: true });
  });

  it("names the adopted folder when this folder was imported into it", () => {
    mark(JSON.stringify({ api: 1, importedInto: "/srv/edge" }));
    expect(adoptedMark(tmp)).toEqual({
      damaged: false,
      importedInto: "/srv/edge",
    });
  });

  it("is read again every time, never remembered", () => {
    expect(adoptedMark(tmp)).toBeNull();
    mark("{}");
    expect(adoptedMark(tmp)).not.toBeNull();
    fs.rmSync(path.join(tmp, ADOPTED_FILE));
    expect(adoptedMark(tmp)).toBeNull();
  });

  it("assertNotAdopted throws edge_adopted.stopped", () => {
    mark("{}");
    let err: unknown;
    try {
      assertNotAdopted(tmp);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(EdgeAdoptedError);
    expect((err as EdgeAdoptedError).code).toBe("edge_adopted.stopped");
    expect((err as EdgeAdoptedError).message).toContain(
      "https://github.com/Monster-Orange/den-edge#undo-a-takeover",
    );
  });

  it("assertNotAdopted passes when there is no marker", () => {
    expect(() => assertNotAdopted(tmp)).not.toThrow();
  });
});

describe("the route copy leaves an adopted folder alone (items 4 and 5)", () => {
  it("makes no docker call and answers adopted", () => {
    mark("{}");
    const r = recorder();
    expect(syncLiveRoutes("edge-c", tmp, r.exec)).toBe("adopted");
    expect(r.calls).toEqual([]);
  });

  it("safeSyncRoutes writes no pending note and no copied-signature", () => {
    mark("{}");
    const r = recorder();
    expect(safeSyncRoutes("edge-c", tmp, { exec: r.exec })).toBe("adopted");
    expect(pendingCopy(tmp)).toBeNull();
    expect(copiedSignature(tmp)).toBeNull();
    expect(r.calls).toEqual([]);
  });

  it("holds no lock behind it", () => {
    mark("{}");
    safeSyncRoutes("edge-c", tmp, { exec: recorder().exec });
    expect(fs.existsSync(path.join(tmp, "live-sync.lock"))).toBe(false);
  });

  it("the 2-second retry never starts a copy", async () => {
    mark("{}");
    const runs: string[] = [];
    const retry = createCopyRetry(
      cfg,
      async (c) => void runs.push(c),
      async () => true,
    );
    expect(await retry()).toBe("none");
    expect(runs).toEqual([]);
  });
});

describe("going back to files after the marker is removed (item 12)", () => {
  it("forces one copy and one restore, though nothing under dynamic/ changed", async () => {
    const runs: string[] = [];
    let restored = 0;
    const sig = path.join(tmp, "live-sync.sig");
    const copied = () => fs.writeFileSync(sig, routeSignature(tmp) + "\n");
    const retry = createCopyRetry(
      cfg,
      async (c) => {
        runs.push(c);
        copied();
      },
      async () => true,
      Date.now,
      () => void restored++,
    );
    copied();
    expect(await retry()).toBe("none");
    mark("{}");
    expect(await retry()).toBe("none");
    fs.rmSync(path.join(tmp, ADOPTED_FILE));
    expect(await retry()).toBe("started");
    expect(runs).toHaveLength(1);
    expect(restored).toBe(1);
    expect(await retry()).toBe("none");
  });

  it("runs a restore that threw again 30 s later, not every tick, and copies only once", async () => {
    const runs: string[] = [];
    let tries = 0;
    let clock = 1_000_000;
    const sig = path.join(tmp, "live-sync.sig");
    const retry = createCopyRetry(
      cfg,
      async (c) => {
        runs.push(c);
        fs.writeFileSync(sig, routeSignature(tmp) + "\n");
      },
      async () => true,
      () => clock,
      () => {
        if (++tries === 1) throw new Error("once");
      },
    );
    mark("{}");
    await retry();
    fs.rmSync(path.join(tmp, ADOPTED_FILE));
    expect(await retry()).toBe("started");
    clock += 29_000;
    await retry();
    expect(tries).toBe(1);
    clock += 1_000;
    await retry();
    await retry();
    expect(tries).toBe(2);
    expect(runs).toHaveLength(1);
  });
});

describe("adopt and undo while a Den's web server keeps retrying (test C)", () => {
  const sigFile = () => path.join(tmp, "live-sync.sig");
  const copied = () => fs.writeFileSync(sigFile(), routeSignature(tmp) + "\n");

  it("two adopt and undo rounds force one copy and one restore each, and none while adopted", async () => {
    const runs: string[] = [];
    let restored = 0;
    const retry = createCopyRetry(
      cfg,
      async (c) => {
        runs.push(c);
        copied();
      },
      async () => true,
      Date.now,
      () => void restored++,
    );
    copied();
    expect(await retry()).toBe("none");
    for (let round = 1; round <= 2; round++) {
      mark("{}");
      expect(await retry()).toBe("none");
      expect(await retry()).toBe("none");
      expect(runs).toHaveLength(round - 1);
      fs.rmSync(path.join(tmp, ADOPTED_FILE));
      expect(await retry()).toBe("started");
      expect(await retry()).toBe("none");
      expect(runs).toHaveLength(round);
      expect(restored).toBe(round);
    }
  });

  it("a marker that appears while a copy is running: the run finishes, then nothing starts until the marker is gone", async () => {
    const runs: string[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const retry = createCopyRetry(
      cfg,
      async (c) => {
        runs.push(c);
        await gate;
        copied();
      },
      async () => true,
    );
    fs.writeFileSync(path.join(tmp, "dynamic", "x.yml"), "x");
    const first = retry();
    expect(await retry()).toBe("busy");
    mark("{}");
    release();
    expect(await first).toBe("started");
    expect(await retry()).toBe("none");
    expect(runs).toHaveLength(1);
    fs.rmSync(path.join(tmp, ADOPTED_FILE));
    copied();
    expect(await retry()).toBe("started");
    expect(runs).toHaveLength(2);
  });
});

describe("edge up, take over and down leave an adopted edge alone (item 6)", () => {
  it("edgeUp stops with edge_adopted.stopped before anything else", async () => {
    mark("{}");
    await expect(edgeUp(cfg())).rejects.toMatchObject({
      code: "edge_adopted.stopped",
    });
    await expect(edgeUp(cfg(), { takeOver: true })).rejects.toMatchObject({
      code: "edge_adopted.stopped",
    });
    expect(fs.existsSync(path.join(tmp, "compose.yml"))).toBe(false);
  });

  it("edgeDown stops with edge_adopted.stopped", () => {
    mark("{}");
    expect(() => edgeDown(cfg())).toThrow(
      expect.objectContaining({ code: "edge_adopted.stopped" }),
    );
  });

  it("a folder imported into another may still be stopped", () => {
    mark(JSON.stringify({ api: 1, importedInto: "/srv/edge" }));
    let err: unknown;
    try {
      edgeDown(cfg());
    } catch (e) {
      err = e;
    }
    expect((err as { code?: string } | undefined)?.code).not.toBe(
      "edge_adopted.stopped",
    );
  });

  it("but an imported folder is never started again", async () => {
    mark(JSON.stringify({ api: 1, importedInto: "/srv/edge" }));
    await expect(edgeUp(cfg())).rejects.toMatchObject({
      code: "edge_adopted.stopped",
    });
  });
});
