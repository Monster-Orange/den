import { describe, expect, it } from "@jest/globals";
import { patchCliRows } from "../../../src/shared/settings-cli-rows.js";

describe("web.local_reads_need_proof", () => {
  const patch = (user: Record<string, unknown>, v: unknown) =>
    patchCliRows(user, { web_local_reads: { need_proof: v } });

  it("true is written, null takes it out", () => {
    const user: Record<string, unknown> = {};
    expect(patch(user, true)).toMatchObject({ ok: true });
    expect(user).toEqual({ web: { local_reads_need_proof: true } });
    expect(patch(user, null)).toMatchObject({ ok: true });
    expect(user).toEqual({});
  });

  it("anything else is refused and writes nothing", () => {
    const user: Record<string, unknown> = {};
    expect(patch(user, "yes")).toMatchObject({ ok: false });
    expect(user).toEqual({});
  });
});
