import { describe, expect, it } from "@jest/globals";
import { helpFor, helpLangOf } from "../../../src/ui/server/known-refusals.js";

const CAP = {
  ok: false,
  code: "cap",
  error: "3 agents are running and agents.max_concurrent is 3",
};

describe("issue 3003: the alert's language is the one chosen in Den", () => {
  it("each chosen language gives itself; nothing chosen or an unknown value gives English", () => {
    expect(helpLangOf("ja")).toBe("ja");
    expect(helpLangOf("es")).toBe("es");
    expect(helpLangOf("en")).toBe("en");
    expect(helpLangOf(undefined)).toBe("en");
    expect(helpLangOf("fr")).toBe("en");
    expect(helpLangOf(7)).toBe("en");
  });

  it("the three languages give three different alerts", () => {
    const titles = (["en", "es", "ja"] as const).map(
      (l) => helpFor("cap", CAP, helpLangOf(l))!.title,
    );
    expect(new Set(titles).size).toBe(3);
  });
});
