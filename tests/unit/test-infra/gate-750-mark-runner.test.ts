import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as path from "path";

function mark(reads: unknown[]) {
  const js = `
    const { heldMark } = await import("./gate/750.mjs");
    const reads = ${JSON.stringify(reads)};
    let i = 0;
    const out = await heldMark({ sleep: async () => {} }, async () => reads[Math.min(i++, reads.length - 1)], "g/held", 50);
    console.log(JSON.stringify(out));
  `;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", js], {
    cwd: path.resolve(__dirname, "../../.."),
    encoding: "utf8",
    timeout: 60_000,
  });
  if (!r.stdout) throw new Error(r.stderr);
  return JSON.parse(r.stdout) as {
    state: string | null;
    reason: string | null;
  };
}

describe("gate 750: the member's mark", () => {
  it("returns held and its reason once Hub has them", () => {
    expect(
      mark([
        [{ address: "g/held", state: "sending" }],
        [{ address: "g/held", state: "held", reason: "r" }],
      ]),
    ).toEqual({ state: "held", reason: "r" });
  });

  it("never held: reports the last mark Hub showed", () => {
    expect(mark([[{ address: "g/held", state: "queued" }]])).toEqual({
      state: "queued",
      reason: null,
    });
  });

  it("no row for the member: no state", () => {
    expect(mark([[]])).toEqual({ state: null, reason: null });
  });
});
