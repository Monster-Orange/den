import { describe, expect, it, jest } from "@jest/globals";
import { serviceTarget } from "../../../src/projects/service-target.js";

jest.mock(
  "../../../src/projects/environment-manager/service-runner.js",
  () => ({
    resolveService: (service: string) => ({
      address: service,
      repoPath: "/nowhere/shop",
      repoName: "shop",
      subsystem: "web",
    }),
    isInteractiveServiceCommand: () => false,
  }),
);

const runs = () => [
  {
    id: "r1",
    address: "shop/web",
    workspace: "p",
    agent: "a-1",
    dir: "/w/feature",
    branch: "w/feature",
    command: "npm run dev",
    startedAt: 0,
    endsAt: 3_600_000,
    mainRan: true,
  },
];

describe("issue 3420: plain service_try while a worktree run holds it", () => {
  it("is refused and names the holder", () => {
    const r = serviceTarget("shop/web", "p", { runs });
    expect(r.ok).toBe(false);
    expect(r.ok ? "" : r.error).toContain("a-1");
  });

  it("goes ahead for a service no run holds", () => {
    expect(serviceTarget("shop/api", "p", { runs })).toEqual({
      ok: true,
      address: "shop/api",
    });
  });
});
