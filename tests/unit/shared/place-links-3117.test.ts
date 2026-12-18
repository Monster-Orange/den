import { describe, expect, it } from "@jest/globals";
import { PLACES, atPlace, placeUrl } from "../../../src/shared/place-links.js";

const cfg = (url?: string) => () => ({ web: url ? { url } : {} }) as never;

describe("issue 3117: a place a message names is a link to that exact pane", () => {
  it("is the Den's own full address when a public one is set", () => {
    expect(
      placeUrl(PLACES.accessWaiting, cfg("https://den.example.test/")),
    ).toBe("https://den.example.test/settings#access.waiting");
  });

  it("is a relative link when no public address is set, never a loopback one", () => {
    expect(placeUrl(PLACES.accessWaiting, cfg())).toBe(
      "/settings#access.waiting",
    );
    expect(placeUrl(PLACES.accessWaiting, cfg("http://127.0.0.1:7777"))).toBe(
      "/settings#access.waiting",
    );
  });

  it("puts the link after the words that name the place", () => {
    expect(
      atPlace(
        "Settings › Access",
        PLACES.accessWaiting,
        cfg("https://den.example.test"),
      ),
    ).toBe(
      "Settings › Access (https://den.example.test/settings#access.waiting)",
    );
  });

  it("every place is a settings row or pane address", () => {
    for (const path of Object.values(PLACES))
      expect(path).toMatch(/^\/(settings[#?]|agents|local-dev)/);
  });
});
