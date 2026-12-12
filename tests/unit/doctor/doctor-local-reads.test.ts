import { describe, expect, it } from "@jest/globals";
import { localReadsLines } from "../../../src/doctor/doctor-local-reads.js";

const codes = (on: boolean, runtime: boolean) =>
  localReadsLines(on, runtime, "Den").checks.map((c) => [c.id, c.code]);

describe("the doctor's local-reads row", () => {
  it("a container runtime, the Setting off: says reads are open", () => {
    expect(codes(false, true)).toEqual([["local_reads", "local_reads_open"]]);
    expect(
      localReadsLines(false, true, "Den").checks[0]!.settings,
    ).toBeTruthy();
  });

  it("a container runtime, the Setting on: says proof is needed", () => {
    expect(codes(true, true)).toEqual([
      ["local_reads", "local_reads_need_proof"],
    ]);
  });

  it("no container runtime: no row", () => {
    expect(localReadsLines(false, false, "Den")).toEqual({
      lines: [],
      checks: [],
    });
  });
});
