import { describe, expect, it } from "@jest/globals";
import {
  compareRepos,
  describeRollup,
  rollupRepo,
} from "../../../src/doctor/rollup.js";
import { enText } from "./helpers/en-catalog.js";
import {
  rollupRepoHealth,
  type ServiceHealthResult,
} from "../../../src/projects/environment-manager/health.js";
import { buildRow } from "../../../src/ui/server/public/health-fit.js";
import {
  problemCards,
  statusSummary,
} from "../../../src/page-frame/ui/topbar.js";
import { repoRollup } from "../../../src/ui/server/public/graph-model.js";

const sig = (service: string, ok: boolean | null, isEntrypoint = false) => ({
  service,
  ok,
  isEntrypoint,
});

describe("rollupRepo", () => {
  it("entry service down → down, naming it", () => {
    const r = rollupRepo("shop", [sig("web", false, true), sig("db", true)]);
    expect(r).toMatchObject({ state: "down", entry: "web", down: ["web"] });
    expect(describeRollup(r)).toBe("down (web down)");
  });

  it("another checked service down → degraded, naming it", () => {
    const r = rollupRepo("arbor", [
      sig("web", true, true),
      sig("mailpit", false),
    ]);
    expect(r).toMatchObject({ state: "degraded", down: ["mailpit"] });
    expect(describeRollup(r)).toBe("degraded (mailpit down)");
  });

  it("a redirect is counted as a redirect, not as not checked", () => {
    const r = rollupRepo("shop", [
      sig("web", true, true),
      { service: "admin", ok: null, redirect: true },
      sig("jobs", null),
    ]);
    expect(r).toMatchObject({ state: "ok", unchecked: 1, redirected: 1 });
    expect(describeRollup(r)).toBe("healthy, 1 redirect, 1 not checked");
    expect(
      describeRollup(
        rollupRepo("site", [{ service: "site", ok: null, redirect: true }]),
      ),
    ).toBe("unknown (1 redirect)");
  });

  it("all up → healthy", () => {
    expect(
      rollupRepo("shop", [sig("web", true, true), sig("db", true)]).state,
    ).toBe("ok");
  });

  it("no data → unknown", () => {
    expect(rollupRepo("shop", []).state).toBe("unknown");
  });

  it("a single service is the entry: its own name or not", () => {
    expect(rollupRepo("api", [sig("server", false)]).state).toBe("down");
    expect(rollupRepo("api", [sig("api", false), sig("db", true)]).state).toBe(
      "down",
    );
  });

  describe("unchecked services never count", () => {
    it("1 probed-up service and 25 unchecked → healthy, 25 not checked", () => {
      const r = rollupRepo("platform", [
        sig("gateway", true),
        ...Array.from({ length: 25 }, (_, i) => sig(`svc-${i}`, null)),
      ]);
      expect(r).toMatchObject({ state: "ok", checked: 1, unchecked: 25 });
      expect(describeRollup(r)).toBe("healthy, 25 not checked");
    });

    it("every service unchecked and no repo URL → unknown", () => {
      const r = rollupRepo("platform", [
        sig("a", null),
        sig("b", null),
        sig("c", null),
      ]);
      expect(r.state).toBe("unknown");
      expect(describeRollup(r)).toBe(enText("gr.roll.unknown"));
    });

    it("the repo URL answers and every other service is unchecked → healthy", () => {
      expect(
        rollupRepo("site", [
          sig("site", true),
          sig("worker", null),
          sig("cron", null),
        ]).state,
      ).toBe("ok");
    });

    it("pending (not probed yet) is unknown, never down", () => {
      expect(rollupRepo("x", [{ service: "x", ok: undefined }]).state).toBe(
        "unknown",
      );
      expect(
        rollupRepo("x", [sig("x", true, true), { service: "y", ok: undefined }])
          .state,
      ).toBe("ok");
    });

    it("an unchecked entry with a checked sidecar down → degraded", () => {
      expect(
        rollupRepo("x", [sig("web", null, true), sig("mailpit", false)]).state,
      ).toBe("degraded");
    });
  });
});

describe("compareRepos", () => {
  it("down, degraded, ok, then unknown; within a state the focused workspace's, then by name", () => {
    const repos = [
      { repo: "b", state: "ok" as const },
      { repo: "z", state: "ok" as const, focused: true },
      { repo: "q", state: "unknown" as const },
      { repo: "a", state: "ok" as const },
      { repo: "m", state: "degraded" as const },
      { repo: "d", state: "down" as const },
    ];
    expect(repos.sort(compareRepos).map((r) => r.repo)).toEqual([
      "d",
      "m",
      "z",
      "a",
      "b",
      "q",
    ]);
  });
});

describe("the header, the chip, the graph and status agree (one service down)", () => {
  const health = [
    { repo: "arbor", service: "web", ok: true, isEntrypoint: true },
    { repo: "arbor", service: "mailpit", ok: false },
    { repo: "arbor", service: "worker", ok: null },
    { repo: "calm", service: "calm", ok: true },
  ];
  const status: ServiceHealthResult[] = health.map((h) => ({
    address: h.service === h.repo ? h.repo : `${h.repo}/${h.service}`,
    repoName: h.repo,
    subsystem: h.service,
    repoPath: `/repos/${h.repo}`,
    mode: "managed",
    branch: "main",
    health: h.ok === true ? "ok" : h.ok === false ? "error" : "unknown",
  }));

  it("all say degraded, naming mailpit", () => {
    const { flat } = buildRow(health, null);
    const arbor = flat.find((r: { repo: string }) => r.repo === "arbor");
    expect(arbor.state).toBe("degraded");
    expect(arbor.rollup.down).toEqual(["mailpit"]);
    expect(flat.map((r: { repo: string }) => r.repo)).toEqual([
      "arbor",
      "calm",
    ]);
    expect(statusSummary({ flat })).toMatchObject({ state: "bad", down: 1 });
    expect(problemCards({ flat }).map((c: { id: string }) => c.id)).toEqual([
      "arbor/mailpit",
    ]);
    const m = {
      byRepo: new Map([
        [
          "arbor",
          health
            .filter((h) => h.repo === "arbor")
            .map((h) => ({
              name: h.service,
              entry: !!h.isEntrypoint,
              health: { ok: h.ok },
            })),
        ],
      ]),
    };
    expect(repoRollup(m, "arbor")).toEqual(arbor.rollup);
    const rows = rollupRepoHealth(status, (repo) =>
      repo === "arbor" ? "web" : undefined,
    );
    const row = rows.find((r) => r.repoName === "arbor")!;
    expect(row.address).toBe("arbor");
    expect(row.health).toBe("error");
    expect(row.rollup).toEqual(arbor.rollup);
    expect(describeRollup(row.rollup!)).toBe("degraded (mailpit down)");
  });
});

describe("the header, the graph and status agree on a redirect", () => {
  it("all say healthy, 1 redirect", () => {
    const health = [
      { repo: "shop", service: "web", ok: true, isEntrypoint: true },
      { repo: "shop", service: "admin", ok: null, redirect: "/login" },
    ];
    const { flat } = buildRow(health, null);
    const shop = flat.find((r: { repo: string }) => r.repo === "shop");
    expect(describeRollup(shop.rollup)).toBe("healthy, 1 redirect");
    const m = {
      byRepo: new Map([
        [
          "shop",
          health.map((h) => ({
            name: h.service,
            entry: !!h.isEntrypoint,
            health: { ok: h.ok, redirect: h.redirect ?? null },
          })),
        ],
      ]),
    };
    expect(repoRollup(m, "shop")).toEqual(shop.rollup);
    const [row] = rollupRepoHealth(
      health.map((h) => ({
        address: `shop/${h.service}`,
        repoName: "shop",
        subsystem: h.service,
        repoPath: "/repos/shop",
        mode: "managed" as const,
        branch: "main",
        health: h.ok ? ("ok" as const) : ("unknown" as const),
        ...(h.redirect ? { healthDetail: `redirect 302 → ${h.redirect}` } : {}),
      })),
      () => "web",
    );
    expect(row.rollup).toEqual(shop.rollup);
  });
});

describe("a repo whose checks haven't all answered (0.3.0-dev.17)", () => {
  it("one answered-down service and the others unanswered → unknown", () => {
    const r = rollupRepo("mail", [
      sig("mailpit", false),
      { service: "web", ok: null, awaiting: true },
    ]);
    expect(r).toMatchObject({ state: "unknown", down: [], awaiting: 1 });
    expect(describeRollup(r)).toBe(enText("gr.roll.awaiting"));
  });
  it("every check answered (pending counts as answered) → the usual rule", () => {
    const r = rollupRepo("mail", [sig("mailpit", false), sig("web", null)]);
    expect(r).toMatchObject({ state: "degraded", awaiting: 0 });
    const row = buildRow(
      [
        { repo: "mail", service: "mailpit", ok: false },
        { repo: "mail", service: "web", ok: null, awaiting: true },
      ],
      null,
    );
    expect(row.flat[0].state).toBe("unknown");
  });
});
