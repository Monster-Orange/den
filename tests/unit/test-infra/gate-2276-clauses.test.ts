import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as path from "path";
import { pathToFileURL } from "url";

const ROOT = path.resolve(__dirname, "../../..");
const GATE = pathToFileURL(path.join(ROOT, "gate/2276.mjs")).href;

interface Row {
  ok: boolean | null;
  skip?: string;
}

function judge(seen: unknown): Row[] {
  const r = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import { expect } from ${JSON.stringify(GATE)};
process.stdout.write(JSON.stringify(expect(JSON.parse(process.argv[1]))));`,
      JSON.stringify(seen),
    ],
    { timeout: 90_000, killSignal: "SIGKILL", encoding: "utf8" },
  );
  expect(r.status).toBe(0);
  return JSON.parse(r.stdout) as Row[];
}

const good = (o: Record<string, object> = {}, observedMs = 900000) => ({
  observedMs,
  has: {
    hadTools: true,
    failedWhileDown: true,
    restartsWhileDown: 0,
    restarts: 0,
    calls: 14,
    okCalls: 14,
    ...o.has,
  },
  late: {
    failedWhileDown: true,
    restartsWhileDown: 0,
    restarts: 1,
    gotTools: true,
    ...o.late,
  },
  broken: {
    failedWhileDown: true,
    restartsWhileDown: 0,
    restarts: 1,
    stillMissing: true,
    bells: 1,
    ...o.broken,
  },
});
const oks = (seen: unknown) => judge(seen).map((r) => r.ok);

describe("the restart-loop check's verdict (issue 2276)", () => {
  it("passes a run with one restart for each agent that lacked the tools", () => {
    expect(oks(good())).toEqual([true, true, true]);
  });

  it("fails the first clause when an agent with the tools was restarted", () => {
    expect(oks(good({ has: { restarts: 1 } }))[0]).toBe(false);
  });

  it("fails the last clause on a restart loop", () => {
    expect(oks(good({ broken: { restarts: 6 } }))[2]).toBe(false);
  });

  it("fails a restart while Hub was down", () => {
    expect(oks(good({ broken: { restartsWhileDown: 1 } }))[1]).toBe(false);
  });

  it("proves nothing when the outage never reached the agent", () => {
    expect(oks(good({ has: { failedWhileDown: false } }))[0]).toBe(false);
    expect(oks(good({ broken: { stillMissing: false } }))[2]).toBe(false);
  });

  it("fails a run shorter than 15 minutes", () => {
    const got = oks(good({}, 899000));
    expect([got[0], got[2]]).toEqual([false, false]);
  });

  it("reports a bed without the second Den as not run", () => {
    expect(judge({ skip: "needs-den2" }).map((r) => r.ok)).toEqual([
      null,
      null,
      null,
    ]);
  });
});
