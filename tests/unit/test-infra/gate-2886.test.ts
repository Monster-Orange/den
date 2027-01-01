import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as path from "path";

const ROOT = path.resolve(__dirname, "../../..");

type Row = { ok: boolean | null; skip?: string };
type Out = { rows?: Row[]; error?: string; leftOnSocket: string[] };

function bed(fault: string | null): Out & { rows: Row[] } {
  const js = `
    const g = await import("./gate/2886.mjs");
    const { runLikeBed } = await import("./tests/fixtures/gate-runner-like.mjs");
    const { fakeDen } = await import("./tests/fixtures/gate2886-fake-den.mjs");
    const den = fakeDen(${JSON.stringify(fault)});
    const out = await runLikeBed("2886.mjs", g, den.ctx);
    const leftOnSocket = den.leftOnSocket();
    den.close();
    process.stdout.write(JSON.stringify({ ...out, leftOnSocket }));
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

const run = (fault: string | null) => bed(fault).rows;

const oks = (fault: string | null) => run(fault).map((x) => x.ok);

describe("gate/2886: each clause passes on a sound Den and fails on its planted fault", () => {
  it("all six pass with nothing planted", () => {
    expect(oks(null)).toEqual([true, true, true, true, true, true]);
  });

  it.each([
    ["idle-twice", 0],
    ["idle-typed", 0],
    ["busy-read-mid-turn", 1],
    ["never-resent", 2],
    ["behind-lost", 2],
    ["told-twice", 3],
    ["stuck-row", 3],
    ["draft-held", 4],
    ["draft-typed", 4],
    ["draft-submitted", 4],
    ["keys-lost", 4],
    ["dialog-typed", 5],
  ])("%s fails clause %i", (fault, clause) => {
    expect(oks(fault)[clause]).toBe(false);
  });

  it("a stub with no socket leaves every clause not run, never passed", () => {
    expect(run("no-socket-stub").map((x) => [x.ok, x.skip])).toEqual(
      Array(6).fill([null, "needs-stub-socket"]),
    );
  });

  it.each([[null], ["server-slow"]])(
    "leaves no agent running with the stub socket on (fault %s)",
    (fault) => {
      expect(bed(fault).leftOnSocket).toEqual([]);
    },
  );

  it("a bed that refuses the test person the terminal leaves typing not run", () => {
    const rows = run("terminal-refused");
    expect([rows[4].ok, rows[4].skip]).toEqual([null, "needs-person-terminal"]);
    expect(rows.filter((x) => x.ok === true)).toHaveLength(5);
  });

  it("a restart that waits for the person's Allow is not run", () => {
    const rows = run("restart-held");
    expect([rows[3].ok, rows[3].skip]).toEqual([null, "person"]);
  });
});
