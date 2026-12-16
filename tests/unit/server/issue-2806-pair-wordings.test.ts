import { describe, expect, it } from "@jest/globals";
import { fromKey, why } from "../../../src/page-frame/ui/pair-text.js";

const key = (k: string) => k;

describe("issue 2806: the approve pop-up picks its wording by key", () => {
  it("a wrong or malformed code gives the code-doesn't-match key", () => {
    expect(why("wrong", key)).toBe("pair.wrong");
    expect(why("malformed", key)).toBe("pair.wrong");
  });

  it("other codes keep their own keys, an unknown one gives none", () => {
    expect(why("rate_limited", key)).toBe("pair.busy");
    expect(why("approve_needs_browser", key)).toBe(
      "set.access.approveNeedsBrowser",
    );
    expect(why("something_else", key)).toBe("");
  });

  it("a computer whose address Den couldn't see gets the unseen keys", () => {
    expect(fromKey({ client: "" })).toBe("pair.fromUnseen");
    expect(fromKey({})).toBe("pair.fromUnseen");
    expect(fromKey({ clientName: "Ana's laptop" })).toBe(
      "pair.fromUnseenNamed",
    );
  });

  it("a computer with a seen address gets the seen keys", () => {
    expect(fromKey({ client: "203.0.113.7" })).toBe("pair.from");
    expect(fromKey({ client: "203.0.113.7", clientName: "Ana's laptop" })).toBe(
      "pair.fromNamed",
    );
  });
});
