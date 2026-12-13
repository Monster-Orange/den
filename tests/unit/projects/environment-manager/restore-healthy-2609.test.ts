import { describe, expect, it } from "@jest/globals";
import {
  machineBootedAt,
  mayStillBeUp,
  restoreServicesOnBoot,
  type HealthVerdict,
} from "../../../../src/projects/environment-manager/restore-on-boot.js";

async function run(
  addresses: string[],
  o: {
    health: (address: string) => HealthVerdict;
    mayBeUp?: (address: string) => boolean;
  },
) {
  const execs: string[][] = [];
  const forgotten: string[] = [];
  const r = await restoreServicesOnBoot(new Map([["harbor", addresses]]), {
    enabled: true,
    isActive: () => true,
    forget: (a) => forgotten.push(a),
    exec: async (_ws, addrs) => {
      execs.push([...addrs]);
      return 0;
    },
    stillDown: async () => [],
    health: async (_ws, a) => o.health(a),
    mayBeUp: o.mayBeUp ?? (() => true),
    sleep: async () => undefined,
    log: () => undefined,
  });
  return { r, execs, forgotten };
}

describe("issue 2609: a restart leaves a healthy service alone", () => {
  it("check passes before the first try: no up, the record is kept, not listed as brought back", async () => {
    const { r, execs, forgotten } = await run(["kiosk/web"], {
      health: () => "ok",
    });
    expect(execs).toEqual([]);
    expect(forgotten).toEqual([]);
    expect(r.brought).toEqual([]);
    expect(r.restored).toEqual([]);
    expect(r.failed).toEqual([]);
    expect(r.failedServices).toEqual([]);
  });

  it.each<[string, HealthVerdict]>([
    ["a failing check", "error"],
    ["no check", null],
  ])("%s: brought back as before", async (_n, verdict) => {
    let checks = 0;
    const { r, execs, forgotten } = await run(["kiosk/web"], {
      health: () => (checks++ === 0 ? verdict : "ok"),
    });
    expect(execs).toEqual([["kiosk/web"]]);
    expect(forgotten).toEqual(["kiosk/web"]);
    expect(r.brought).toEqual(["kiosk/web"]);
  });

  it("only the one that is down gets up", async () => {
    let asked = false;
    const { r, execs, forgotten } = await run(["kiosk/web", "kiosk/worker"], {
      health: (a) => {
        if (a === "kiosk/web") return "ok";
        const first = !asked;
        asked = true;
        return first ? "error" : "ok";
      },
    });
    expect(execs).toEqual([["kiosk/worker"]]);
    expect(forgotten).toEqual(["kiosk/worker"]);
    expect(r.brought).toEqual(["kiosk/worker"]);
  });

  it("a service that can't still be up is brought back even when its check passes", async () => {
    const { execs } = await run(["kiosk/web"], {
      health: () => "ok",
      mayBeUp: () => false,
    });
    expect(execs).toEqual([["kiosk/web"]]);
  });
});

describe("issue 2609: which records can still be up", () => {
  const bootedAt = Date.parse("2026-03-02T00:00:00Z");
  const rec = (address: string, at: string) => ({
    address,
    repoName: address.split("/")[1]!,
    subsystem: "app",
    repoPath: "/nowhere",
    logPath: "/nowhere",
    startedAt: new Date(at),
  });
  const records = [
    rec("kiosk/web", "2026-03-03T00:00:00Z"),
    rec("kiosk/old", "2026-03-01T00:00:00Z"),
    rec("kiosk/gone", "2026-03-03T00:00:00Z"),
    rec("kiosk/undated", ""),
    { ...rec("kiosk/box", "2026-03-03T00:00:00Z"), containers: ["box-1"] },
  ];
  const up = (address: string, at: number | null = bootedAt) =>
    mayStillBeUp(records, {
      bootedAt: at,
      pruned: new Map([["kiosk/gone", "dead"]]),
      running: new Set<string>(),
    })(address);

  it("started since the machine booted", () => {
    expect(up("kiosk/web")).toBe(true);
  });
  it("started before the machine booted: no", () => {
    expect(up("kiosk/old")).toBe(false);
  });
  it("cleared as dead at startup: no", () => {
    expect(up("kiosk/gone")).toBe(false);
  });
  it("its own containers are gone: no", () => {
    expect(up("kiosk/box")).toBe(false);
  });
  it("no start time, or no boot time: no", () => {
    expect(up("kiosk/undated")).toBe(false);
    expect(up("kiosk/web", null)).toBe(false);
  });
  it("no record: no", () => {
    expect(up("kiosk/other")).toBe(false);
  });
});

describe("issue 2609: when the machine booted", () => {
  it("now minus the uptime", () => {
    expect(machineBootedAt(() => 60, 100_000)).toBe(40_000);
  });
  it.each<[string, () => number]>([
    ["zero", () => 0],
    ["not a number", () => Number.NaN],
    [
      "a throw",
      () => {
        throw new Error("no uptime");
      },
    ],
  ])("an uptime of %s: unknown", (_n, uptime) => {
    expect(machineBootedAt(uptime, 100_000)).toBeNull();
  });
});
