import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as path from "path";

const ROOT = path.resolve(__dirname, "../../..");

type Row = {
  clause: string;
  ok: boolean | null;
  detail: string;
  skip?: string;
};

function bed(fault: string | null): Row[] {
  const js = `
    const g = await import("./gate/732.mjs");
    const { runLikeBed } = await import("./tests/fixtures/gate-runner-like.mjs");
    const { fakeDen } = await import("./tests/fixtures/gate732-fake-den.mjs");
    const den = fakeDen(${JSON.stringify(fault)});
    const out = await runLikeBed("732.mjs", g, den.ctx);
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

const oks = (fault: string | null) => bed(fault).map((x) => x.ok);

describe("gate/732: each clause passes on a sound Den and fails on its planted fault", () => {
  it("all three pass with nothing planted", () => {
    expect(oks(null)).toEqual([true, true, true]);
  });

  it.each([
    "no-reason",
    "other-reason",
    "typed-mid-turn",
    "typed-twice",
    "held-after-turn",
    "first-turn-never-over",
    "first-turn-not-seen",
    "first-turn-shown-open",
    "refused-mid-turn",
    "restarts-mid-turn",
    "restarts-after-turn",
    "job-forgotten",
  ])("fails only the mid-turn clause for %s", (fault) => {
    expect(oks(fault)).toEqual([true, false, true]);
  });

  it("fails when the first comment is never typed", () => {
    expect(oks("never-typed").slice(0, 2)).toEqual([false, false]);
  });

  it("measures nothing when Den sees no job", () => {
    expect(bed("no-job").map((x) => x.skip)).toEqual(
      Array(3).fill("needs-background-job"),
    );
  });
});
