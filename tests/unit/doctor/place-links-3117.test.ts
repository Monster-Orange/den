import { describe, expect, it } from "@jest/globals";
import { ownerGithubHint } from "../../../src/doctor/doctor-owner.js";
import { placeUrl } from "../../../src/edge/web-url.js";

describe("issue 3117: a Doctor row that names a place carries its link", () => {
  it("the owner hint links to the owner row", () => {
    expect(ownerGithubHint("someone", "den")).toContain(
      "/settings#access.owner",
    );
  });

  it("a place link is the Den's own address when one is set, else relative", () => {
    const cfg = (url?: string) => () => ({ web: url ? { url } : {} }) as never;
    expect(
      placeUrl("/settings#agents.hub", cfg("https://den.example.test/")),
    ).toBe("https://den.example.test/settings#agents.hub");
    expect(placeUrl("/settings#agents.hub", cfg())).toBe(
      "/settings#agents.hub",
    );
    expect(placeUrl("/settings#agents.hub", cfg("http://localhost:7777"))).toBe(
      "/settings#agents.hub",
    );
  });
});
