import { describe, it, expect } from "@jest/globals";

import { envFromTitle } from "../../../src/ui/server/release-service.js";

describe("envFromTitle — best-effort environment from a run's display title", () => {
  const ENVS = ["dev", "sandbox", "staging", "prod"];

  it("reads the environment repos that set a run-name emit", () => {
    expect(envFromTitle("[wf-dispatch] main → sandbox", ENVS)).toBe("sandbox");
    expect(envFromTitle("[main-merge] main → staging", ENVS)).toBe("staging");
    expect(envFromTitle("[wf-dispatch] feat/some-branch → prod", ENVS)).toBe(
      "prod",
    );
  });

  it("returns null for repos with no run-name", () => {
    expect(envFromTitle("CD", ENVS)).toBeNull();
    expect(
      envFromTitle("feat(admin): relocate artifacts across the fleet", ENVS),
    ).toBeNull();
  });

  it("rejects an arrow suffix that is not a configured environment", () => {
    expect(envFromTitle("[wf-dispatch] main → notanenv", ENVS)).toBeNull();
    expect(envFromTitle("fix: map a → b in the parser", ENVS)).toBeNull();
    expect(envFromTitle("chore: bump x → y", ENVS)).toBeNull();
  });

  it("matches case-insensitively and normalises to lower case", () => {
    expect(envFromTitle("[wf-dispatch] main → PROD", ENVS)).toBe("prod");
    expect(envFromTitle("[wf-dispatch] main → Sandbox", ENVS)).toBe("sandbox");
  });

  it("tolerates trailing whitespace and missing/empty titles", () => {
    expect(envFromTitle("[wf-dispatch] main → dev   ", ENVS)).toBe("dev");
    expect(envFromTitle("", ENVS)).toBeNull();
    expect(envFromTitle(null, ENVS)).toBeNull();
    expect(envFromTitle(undefined, ENVS)).toBeNull();
  });

  it("returns null when no environments are configured", () => {
    expect(envFromTitle("[wf-dispatch] main → sandbox", [])).toBeNull();
  });

  it("only reads the LAST arrow, so a multi-arrow title can't be spoofed", () => {
    expect(envFromTitle("prod → main → dev", ENVS)).toBe("dev");
  });
});
