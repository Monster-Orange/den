import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { expectedStart, type GateKind } from "../../../src/gate/rules.js";
import { GateStore } from "../../../src/gate/store.js";
import { gateView } from "../../../src/gate/view.js";

const tmps: string[] = [];
afterEach(() => {
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

const T0 = Date.parse("2026-11-22T06:00:00Z");
const MIN = 60_000;

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-gate999-"));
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
    at: () => now,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

type T = ReturnType<typeof setup>;
const WHO = "den · north · agent:coder";

function ran(
  t: T,
  minutes: number[],
  o: { label?: string; who?: string; kind?: GateKind } = {},
) {
  for (const m of minutes) {
    const e = t.store.ask({
      kind: o.kind ?? "browser",
      who: o.who ?? WHO,
      label: o.label ?? "full check",
      pid: 1,
      estimateMin: 10,
    });
    expect(e.grantedAt).toBeDefined();
    t.advance(m * MIN);
    t.store.release(e.id);
  }
}

const ask = (
  t: T,
  estimateMin?: number,
  o: { label?: string; who?: string; kind?: GateKind } = {},
) =>
  t.store.ask({
    kind: o.kind ?? "browser",
    who: o.who ?? WHO,
    label: o.label ?? "full check",
    pid: 1,
    ...(estimateMin !== undefined ? { estimateMin } : {}),
  });

describe("no estimate given (issue 999)", () => {
  it("5 past runs of the label: their median", () => {
    const t = setup();
    ran(t, [70, 74, 90, 72, 80]);
    const e = ask(t);
    expect(e).toMatchObject({
      estimateMin: 74,
      estimateFrom: "label",
    });
    expect(e.expectedMin ?? e.estimateMin).toBe(74);
  });

  it("only the last 10 of the label count", () => {
    const t = setup();
    ran(t, [500, 500, 500, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10]);
    expect(ask(t).estimateMin).toBe(10);
  });

  it("fewer than 3 of the label: the asker's runs of that kind", () => {
    const t = setup();
    ran(t, [30, 40], { label: "full check" });
    ran(t, [20, 22, 24], { label: "unit" });
    ran(t, [99, 99, 99], { label: "lint", kind: "cpu" });
    expect(ask(t)).toMatchObject({ estimateMin: 24, estimateFrom: "actor" });
  });

  it("none: the kind's default, 10 min", () => {
    const t = setup();
    ran(t, [50, 50, 50], { who: "den · south · a person" });
    expect(ask(t, undefined, { label: "new" })).toMatchObject({
      estimateMin: 10,
      estimateFrom: "default",
    });
  });
});

describe("a given estimate against the median (issue 999)", () => {
  it("over twice the median: kept, flagged, and the queue uses the median", () => {
    const t = setup();
    ran(t, [70, 74, 90, 72, 80]);
    const e = ask(t, 150);
    expect(e).toMatchObject({
      estimateMin: 150,
      estimateFrom: "given",
      expectedMin: 74,
      expectedFrom: "label",
      padded: true,
    });
    const w = ask(t, 10, { label: "other", who: "den · south · a person" });
    expect(expectedStart(t.store.list(), w.id, t.at())).toBe(t.at() + 74 * MIN);
  });

  it("at twice the median or under: not flagged, the given one is used", () => {
    const t = setup();
    ran(t, [70, 74, 90, 72, 80]);
    const e = ask(t, 148);
    expect(e).toMatchObject({ estimateMin: 148, estimateFrom: "given" });
    expect(e.padded).toBeUndefined();
    expect(e.expectedMin).toBeUndefined();
  });

  it("another command's median never marks a given estimate padded (issue 1537)", () => {
    const t = setup();
    ran(t, [1, 1, 1, 1, 1], { label: "one file" });
    const e = ask(t, 6, { label: "final x3" });
    expect(e).toMatchObject({ estimateMin: 6, estimateFrom: "given" });
    expect(e.padded).toBeUndefined();
    expect(e.expectedMin).toBeUndefined();
    const w = ask(t, 10, { label: "other", who: "den · south · a person" });
    expect(expectedStart(t.store.list(), w.id, t.at())).toBe(t.at() + 6 * MIN);
  });

  it("no history: a given estimate is never flagged", () => {
    const t = setup();
    expect(ask(t, 500).padded).toBeUndefined();
  });
});

describe("gate status --json says both, and where each came from (issue 999)", () => {
  it("estimate and expected, each with its source; the flag", () => {
    const t = setup();
    ran(t, [70, 74, 90, 72, 80]);
    const e = ask(t, 150);
    const s = gateView(t.store, t.at()).slots.find((x) => x.id === e.id)!;
    expect(s).toMatchObject({
      estimate: { minutes: 150, from: "given" },
      expected: { minutes: 74, from: "label" },
      padded: true,
    });
    const plain = ask(t, undefined, { label: "new", kind: "cpu" });
    const p = gateView(t.store, t.at()).slots.find((x) => x.id === plain.id)!;
    expect(p).toMatchObject({
      estimate: { minutes: 10, from: "default" },
      expected: { minutes: 10, from: "default" },
    });
    expect(p).not.toHaveProperty("padded");
  });
});

describe("gate status and the Gate panel show the flag (issue 999)", () => {
  it("the status line: estimate 150 min; this usually takes 74", async () => {
    const { slotLine } = await import("../../../src/gate/cli/gate-command.js");
    const t = setup();
    ran(t, [70, 74, 90, 72, 80]);
    const e = ask(t, 150);
    const all = t.store.list();
    const line = slotLine(e, all, t.at(), t.store.settings());
    expect(line).toContain("estimate 150 min; this usually takes 74");
    const hm = new Date(t.at() + 74 * MIN).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
    expect(line).toContain(`until about ${hm}`);
  });

  it("the panel's row has the line in en, es and ja", () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), "src/gate/ui/gate-chip.js"),
      "utf-8",
    );
    expect(src).toMatch(/t\("gate\.padded"/);
    const pub = path.join(process.cwd(), "src/ui/server/public");
    for (const f of [
      "i18n/en.js",
      "i18n/es.js",
      "i18n/ja.js",
    ])
      expect(fs.readFileSync(path.join(pub, f), "utf-8")).toMatch(
        /"gate\.padded": "[^"]*\{est\}[^"]*\{usual\}/,
      );
  });
});

describe("a padded slot can't hide from the bell (issue 999 with 993)", () => {
  it("past its measured time plus the margin it's overrun; past 2× that it's in the bell", async () => {
    const { overrun, overrunBell } = await import("../../../src/gate/rules.js");
    const { gateOverrunWaiting } =
      await import("../../../src/gate/gate-overrun-bell.js");
    const t = setup();
    ran(t, [8, 8, 8]);
    const e = ask(t, 600);
    expect(e).toMatchObject({ padded: true, expectedMin: 8 });
    const s = t.store.settings();
    const at = (m: number) => e.grantedAt && Date.parse(e.grantedAt) + m * MIN;
    expect(overrun(e, s, at(22) as number)).toBe(false);
    expect(overrun(e, s, at(24) as number)).toBe(true);
    expect(overrunBell(e, s, at(15) as number)).toBe(false);
    expect(overrunBell(e, s, at(17) as number)).toBe(true);
    const [w] = gateOverrunWaiting(t.store.list(), s, at(17) as number);
    expect(w).toMatchObject({ id: e.id, estimateMin: 8, overMin: 9 });
  });

  it("an unpadded slot still goes by its given estimate", async () => {
    const { overrunBell } = await import("../../../src/gate/rules.js");
    const t = setup();
    ran(t, [8, 8, 8]);
    const e = ask(t, 12);
    expect(e.padded).toBeUndefined();
    const g = Date.parse(e.grantedAt!);
    expect(overrunBell(e, t.store.settings(), g + 23 * MIN)).toBe(false);
    expect(overrunBell(e, t.store.settings(), g + 25 * MIN)).toBe(true);
  });
});
