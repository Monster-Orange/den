import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as path from "path";
import { agentScreenCheck } from "../../../src/agents/input-cli.js";
import { getRuntime } from "../../../src/shared/agents/runtimes.js";
import {
  inputLineBlank,
  inputLineEmpty,
  inputLineWords,
} from "../../../src/shared/agents/trust-prompt.js";

const ROOT = path.resolve(__dirname, "../../..");

type Row = {
  clause: string;
  ok: boolean | null;
  detail: string;
  skip?: string;
};
type Out = {
  rows?: Row[];
  error?: string;
  screens: { words: string; suggested: string; empty: string };
};

function bed(fault: string | null): Out & { rows: Row[] } {
  const js = `
    const g = await import("./gate/3458.mjs");
    const { runLikeBed } = await import("./tests/fixtures/gate-runner-like.mjs");
    const { fakeDen } = await import("./tests/fixtures/gate3458-fake-den.mjs");
    const den = fakeDen(${JSON.stringify(fault)});
    const out = await runLikeBed("3458.mjs", g, den.ctx);
    den.close();
    process.stdout.write(JSON.stringify({ ...out, screens: g.SCREENS }));
  `;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", js], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 60_000,
    killSignal: "SIGKILL",
  });
  const out = JSON.parse(r.stdout || "{}") as Out;
  if (!out.rows) throw new Error(`${out.error ?? ""} ${r.stderr}`);
  return { ...out, rows: out.rows };
}

const oks = (fault: string | null) => bed(fault).rows.map((x) => x.ok);

describe("gate/3458: each clause passes on a sound Den and fails on its planted fault", () => {
  it("all three pass with nothing planted", () => {
    expect(oks(null)).toEqual([true, true, true]);
  });

  it.each<[string, boolean[]]>([
    ["words-hold", [false, true, true]],
    ["faint-counts", [true, false, true]],
    ["slash-reads-busy", [true, true, false]],
  ])("fails only its own clause for %s", (fault, want) => {
    expect(oks(fault)).toEqual(want);
  });

  it("says what it saw when a clause fails", () => {
    const saw = JSON.parse(bed("words-hold").rows[0].detail);
    expect([saw.reads, saw.row.state, saw.screen]).toEqual([
      0,
      "waiting",
      "> run the tests",
    ]);
  });

  it("says the watch was not made, not that a message was lost", () => {
    const [first, second] = bed("no-watch").rows;
    expect([first.ok, second.ok]).toEqual([false, true]);
    expect(JSON.parse(first.detail).code).toBe("watch_not_made");
  });

  it("writes the file only once the watch exists, however late", () => {
    expect(oks("late-watch")).toEqual([true, true, true]);
  });

  it("counts a delivery whose message id the bed masks", () => {
    expect(oks("masked-id")).toEqual([true, true, true]);
  });

  it("fails every clause when a message arrives twice", () => {
    expect(oks("twice")).toEqual([false, false, false]);
  });

  it("types again when the terminal drops the first keys", () => {
    expect(oks("slow-socket")).toEqual([true, true, true]);
  });

  it("says what the page showed when no key arrives", () => {
    const rows = bed("keys-dropped").rows;
    expect(rows.map((r) => r.ok)).toEqual([true, false, true]);
    const { notTyped } = JSON.parse(rows[1].detail);
    expect([notTyped.focused, notTyped.closed]).toEqual([
      "Terminal input",
      ["cl-overlay"],
    ]);
  });

  it("reports the draft clause as not run, never as passed, when Den refuses the test person the terminal", () => {
    const rows = bed("terminal-refused").rows;
    expect(rows.map((r) => r.ok)).toEqual([true, null, true]);
    expect(rows[1].skip).toBe("needs-person-terminal");
    expect(rows[1].detail).toContain("1 refused, fixture_scope");
  });

  it("finds the refusal when Den trims its audit file in the middle of the check", () => {
    const rows = bed("audit-trimmed").rows;
    expect(rows.map((r) => r.ok)).toEqual([true, null, true]);
    expect(rows[1].skip).toBe("needs-person-terminal");
    expect(rows[1].detail).toContain("1 refused, fixture_scope");
  });

  it.each([
    "keys-dropped",
    "other-refusal",
    "refused-before",
    "other-agent-refused",
    "audit-trimmed-unrefused",
  ])(
    "still fails the draft clause when no key arrives for another reason: %s",
    (fault) => {
      expect(oks(fault)).toEqual([true, false, true]);
    },
  );

  it("tells a socket that opened from one that never did", () => {
    const socket = (fault: string) =>
      JSON.parse(bed(fault).rows[0].detail).stubSocket;
    expect(socket("words-hold")).toBe("none");
    expect(socket("socket-silent")).toEqual([{ k: "socket", v: "listening" }]);
  });

  it("draws screens Den reads as the stub would show them", () => {
    const { words, suggested, empty } = bed(null).screens;
    const rt = getRuntime("den-claude");
    const shown = (s: string) => `${s}\r\n> `;
    for (const s of [words, suggested, empty])
      expect(agentScreenCheck("den-claude", shown(s))).toBe("ok");
    expect(inputLineWords(shown(words), rt, true)).toBe("runthetests");
    expect(inputLineBlank(shown(suggested), rt)).toBe(true);
    expect(inputLineEmpty(shown(suggested), rt)).toBe(false);
    expect(inputLineBlank(shown(empty), rt)).toBe(true);
  });
});
