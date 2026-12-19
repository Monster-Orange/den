import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as path from "path";

const ROOT = path.resolve(__dirname, "../../..");

type Row = { ok: boolean | null; skip?: string };

function run(fault: string | null): Row[] {
  const js = `
    const g = await import("./gate/2886.mjs");
    const { runLikeBed } = await import("./tests/fixtures/gate-runner-like.mjs");
    const { fakeDen } = await import("./tests/fixtures/gate2886-fake-den.mjs");
    const den = fakeDen(${JSON.stringify(fault)});
    const out = await runLikeBed("2886.mjs", g, den.ctx);
    den.close();
    process.stdout.write(JSON.stringify(out));
  `;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", js], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 60_000,
    killSignal: "SIGKILL",
  });
  const out = JSON.parse(r.stdout || "{}") as { rows?: Row[]; error?: string };
  if (!out.rows) throw new Error(`${out.error ?? ""} ${r.stderr}`);
  return out.rows;
}

const oks = (fault: string | null) => run(fault).map((x) => x.ok);

describe("gate/2886: each clause passes on a sound Den and fails on its planted fault", () => {
  it("all four pass with nothing planted", () => {
    expect(oks(null)).toEqual([true, true, true, true]);
  });

  it.each([
    ["idle-twice", 0],
    ["idle-typed", 0],
    ["busy-read-mid-turn", 1],
    ["never-resent", 2],
    ["behind-lost", 2],
    ["told-twice", 3],
    ["stuck-row", 3],
  ])("%s fails clause %i", (fault, clause) => {
    expect(oks(fault)[clause]).toBe(false);
  });

  it("a stub with no socket leaves every clause not run, never passed", () => {
    expect(run("no-socket-stub").map((x) => [x.ok, x.skip])).toEqual(
      Array(4).fill([null, "needs-stub-socket"]),
    );
  });

  it("a restart that waits for the person's Allow is not run", () => {
    const rows = run("restart-held");
    expect([rows[3].ok, rows[3].skip]).toEqual([null, "person"]);
  });
});
