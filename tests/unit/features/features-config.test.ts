import { describe, expect, it } from "@jest/globals";
import {
  featureForPath,
  featureProblems,
  featuresOf,
} from "../../../src/shared/features.js";

describe("issue 2486: features.verify and features.releases", () => {
  it.each([[{}], [{ features: {} }], [{ features: null }]])(
    "both are off in %j, with nothing to warn about",
    (c) => {
      expect(featuresOf(c)).toEqual({ verify: false, releases: false });
      expect(featureProblems(c)).toEqual([]);
    },
  );

  it("true turns one on", () => {
    expect(featuresOf({ features: { verify: true } })).toEqual({
      verify: true,
      releases: false,
    });
    expect(featuresOf({ features: { releases: true } })).toEqual({
      verify: false,
      releases: true,
    });
  });

  it.each([["true"], [1], [[true]], [{}]])(
    "%j is not a boolean: off, and named",
    (v) => {
      const c = { features: { verify: v, releases: true } };
      expect(featuresOf(c)).toEqual({ verify: false, releases: true });
      expect(featureProblems(c).map((p) => p.key)).toEqual([
        "features.verify",
      ]);
    },
  );

  it("a features block that is not a map reads as both off, and is named", () => {
    const c = { features: "on" };
    expect(featuresOf(c)).toEqual({ verify: false, releases: false });
    expect(featureProblems(c).map((p) => p.key)).toEqual(["features"]);
  });

  it.each([
    ["/verify", "verify"],
    ["/verify.html", "verify"],
    ["/tests", "verify"],
    ["/api/verify/overview", "verify"],
    ["/api/verify/schedules/run", "verify"],
    ["/release", "releases"],
    ["/release.html", "releases"],
    ["/api/release/deploy/active", "releases"],
    ["/test-runs", null],
    ["/environments", null],
    ["/api/verifyx", null],
    ["/releases-notes", null],
  ])("%s belongs to %s", (p, f) => {
    expect(featureForPath(p)).toBe(f);
  });
});
