import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { cmdGate, type GateDeps } from "../../../src/gate/cli/gate-command.js";
import { GateStore } from "../../../src/gate/store.js";

const tmps: string[] = [];
afterEach(() => {
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

const T0 = Date.parse("2026-12-22T06:00:00Z");
const MIN = 60_000;

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-gate3354-"));
  tmps.push(dir);
  let now = T0;
  const store = new GateStore({
    platform: "linux",
    dir,
    now: () => now,
    alive: () => true,
  });
  return {
    store,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

type T = ReturnType<typeof setup>;

const ask = (
  t: T,
  label: string,
  labelled: boolean,
  estimateMin: number,
  who = "den · north · person",
) =>
  t.store.ask({
    kind: "cpu",
    who,
    label,
    ...(labelled ? {} : { labelled: false }),
    pid: 1,
    estimateMin,
  });

function pastRuns(t: T, label: string, labelled: boolean, minutes: number[]) {
  for (const m of minutes) {
    const e = ask(t, label, labelled, 10);
    t.advance(m * MIN);
    t.store.release(e.id);
  }
}

describe("issue 3354: an unlabelled run's label is only its program name", () => {
  it("three quick unlabelled runs of one program do not pad a long unlabelled run", () => {
    const t = setup();
    pastRuns(t, "env", false, [1, 1, 1]);
    const e = ask(t, "env", false, 45);
    expect(e.padded).toBeUndefined();
    expect(e.expectedMin).toBeUndefined();
    expect(e.estimateMin).toBe(45);
  });

  it("unlabelled runs do not set the median of a run with an explicit label of the same name", () => {
    const t = setup();
    pastRuns(t, "env", false, [1, 1, 1]);
    const e = ask(t, "env", true, 45);
    expect(e.padded).toBeUndefined();
    expect(e.estimateFrom).toBe("given");
  });

  it("explicit labels still set the median that pads a long estimate", () => {
    const t = setup();
    pastRuns(t, "full check", true, [2, 2, 2]);
    const e = ask(t, "full check", true, 45);
    expect(e).toMatchObject({
      padded: true,
      expectedMin: 2,
      expectedFrom: "label",
    });
  });

  it("an unlabelled run without an estimate takes its own earlier time, not the label's", () => {
    const t = setup();
    pastRuns(t, "env", false, [3, 3, 3]);
    const e = t.store.ask({
      kind: "cpu",
      who: "den · north · person",
      label: "env",
      labelled: false,
      pid: 1,
    });
    expect(e).toMatchObject({ estimateMin: 3, estimateFrom: "actor" });
  });
});

describe("issue 3354: gate run says whether the label was given", () => {
  function run(argv: string[]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-gate3354cli-"));
    tmps.push(dir);
    const seen: (false | undefined)[] = [];
    const d: GateDeps = {
      store: new GateStore({ platform: "linux", dir, alive: () => true }),
      env: {},
      out: () => {},
      err: () => {},
      now: Date.now,
      sleep: () => Promise.resolve(),
      exec: () => {
        seen.push(d.store.list()[0]?.labelled);
        return { pid: 5151, kill: () => {}, done: Promise.resolve(0) };
      },
      every: () => () => {},
      onSignal: () => () => {},
      exit: () => {},
      pid: 4242,
      cwd: "/x/some-repo",
    };
    return cmdGate(argv, d).then(() => ({
      seen,
      rows: d.store.events().filter((e) => e.event === "released"),
    }));
  }

  it("a run with no --label is marked unlabelled, in the entry and in its released row", async () => {
    const r = await run(["run", "--kind", "cpu", "--", "true"]);
    expect(r.seen).toEqual([false]);
    expect(r.rows.map((e) => e.labelled)).toEqual([false]);
  });

  it("a run with --label is not marked", async () => {
    const r = await run(["run", "--kind", "cpu", "--label", "x", "--", "true"]);
    expect(r.seen).toEqual([undefined]);
    expect(r.rows.map((e) => e.labelled)).toEqual([undefined]);
  });
});
