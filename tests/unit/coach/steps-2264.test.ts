import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { describe, expect, it } from "@jest/globals";
import {
  NO_SOURCE,
  PR_PAGE,
  collectSteps,
  reviewOkNamesHead,
  githubPrSource,
  type SourceAnswer,
  type StepSources,
} from "../../../src/coach/steps.js";
import { checkStuck } from "../../../src/coach/stuck.js";
import type { GhGraphql } from "../../../src/github/watch/gh-http.js";

const MIN = 60_000;
const NOW = Date.parse("2026-12-04T12:00:00Z");

const fact = (id: string, owner: string, since: number) => ({
  id,
  owner,
  since,
  line: `line ${id}`,
});
const ok =
  (...f: ReturnType<typeof fact>[]): (() => Promise<SourceAnswer>) =>
  async () => ({ ok: true, facts: f });

function sources(over: Partial<StepSources> = {}): StepSources {
  return {
    pr_unmerged: ok(),
    dev_tag_no_verdict: ok(),
    bed_pass_no_promote: ok(),
    promote_refused: ok(),
    promote_no_npm: ok(),
    agent_waiting: ok(),
    ...over,
  };
}

function bell() {
  const items: { subject: string; msg?: { key: string } }[] = [];
  return {
    items,
    add: (n: (typeof items)[number]) => {
      items.push(n);
      return null;
    },
  };
}

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "steps-2264-"));

describe("issue 2264: the collector turns each source's facts into steps", () => {
  it("every step code is read, with the backup attached", async () => {
    const c = await collectSteps(
      sources({
        pr_unmerged: ok(fact("1", "a", NOW)),
        dev_tag_no_verdict: ok(fact("2", "b", NOW)),
        bed_pass_no_promote: ok(fact("3", "c", NOW)),
        promote_no_npm: ok(fact("4", "d", NOW)),
      }),
      "builder",
    );
    expect(c.steps.map((s) => [s.code, s.id, s.backup])).toEqual([
      ["pr_unmerged", "1", "builder"],
      ["dev_tag_no_verdict", "2", "builder"],
      ["bed_pass_no_promote", "3", "builder"],
      ["promote_no_npm", "4", "builder"],
    ]);
    expect(c.unknown).toEqual([]);
  });
  it("an agent waiting counts only while it owns a release step", async () => {
    const c = await collectSteps(
      sources({
        pr_unmerged: ok(fact("1", "a", NOW)),
        agent_waiting: ok(fact("w1", "a", NOW), fact("w2", "z", NOW)),
      }),
      "builder",
    );
    expect(
      c.steps.filter((s) => s.code === "agent_waiting").map((s) => s.id),
    ).toEqual(["w1"]);
  });
  it("a source that fails or throws is reported unknown by code", async () => {
    const c = await collectSteps(
      sources({
        dev_tag_no_verdict: NO_SOURCE,
        promote_no_npm: async () => {
          throw new Error("down");
        },
      }),
      "builder",
    );
    expect(c.unknown).toEqual(["dev_tag_no_verdict", "promote_no_npm"]);
  });
});

describe("issue 2264: stalled, moved and unknown steps through the alert", () => {
  const run = async (
    dir: string,
    src: StepSources,
    now: number,
    b: ReturnType<typeof bell>,
  ) => {
    const c = await collectSteps(src, "builder");
    return checkStuck(dir, c.steps, { now, minutes: 30 }, b);
  };
  it("one stalled step alerts once", async () => {
    const dir = tmp();
    const b = bell();
    const src = sources({ pr_unmerged: ok(fact("1", "a", NOW - 40 * MIN)) });
    await run(dir, src, NOW, b);
    await run(dir, src, NOW + 5 * MIN, b);
    expect(b.items).toHaveLength(1);
  });
  it("a moved step re-arms", async () => {
    const dir = tmp();
    const b = bell();
    await run(
      dir,
      sources({ pr_unmerged: ok(fact("1", "a", NOW - 40 * MIN)) }),
      NOW,
      b,
    );
    const later = NOW + 2 * 60 * MIN;
    await run(
      dir,
      sources({ pr_unmerged: ok(fact("1", "a", later - 40 * MIN)) }),
      later,
      b,
    );
    expect(b.items).toHaveLength(2);
  });
  it("stuck, then unknown, then stuck again gives one alert", async () => {
    const dir = tmp();
    const b = bell();
    const stuck = sources({ pr_unmerged: ok(fact("1", "a", NOW - 40 * MIN)) });
    const down = sources({ pr_unmerged: NO_SOURCE });
    const tick = async (src: StepSources, now: number) => {
      const c = await collectSteps(src, "builder");
      return checkStuck(
        dir,
        c.steps,
        { now, minutes: 30, unknown: c.unknown },
        b,
      );
    };
    await tick(stuck, NOW);
    await tick(down, NOW + 10 * MIN);
    await tick(stuck, NOW + 20 * MIN);
    expect(b.items).toHaveLength(1);
  });
  it("an unknown source alerts nothing", async () => {
    const b = bell();
    await run(tmp(), sources({ pr_unmerged: NO_SOURCE }), NOW, b);
    expect(b.items).toHaveLength(0);
  });
});

const HEAD = "a".repeat(40);
const gql = (nodes: unknown[]): { query: GhGraphql; calls: string[] } => {
  const calls: string[] = [];
  return {
    calls,
    query: async (q) => {
      calls.push(q);
      return {
        status: 200,
        headers: {},
        body: { data: { repository: { pullRequests: { nodes } } } },
      };
    },
  };
};
const prNode = (over: Record<string, unknown> = {}) => ({
  number: 7,
  headRefOid: HEAD,
  author: { login: "w7" },
  comments: {
    nodes: [
      {
        body: `Reviewer OK: ${HEAD}\nnotes`,
        createdAt: "2026-12-04T10:00:00Z",
        authorAssociation: "MEMBER",
      },
    ],
  },
  commits: {
    nodes: [
      {
        commit: {
          statusCheckRollup: {
            contexts: {
              nodes: [
                {
                  __typename: "CheckRun",
                  name: "ci-ok",
                  conclusion: "SUCCESS",
                  completedAt: "2026-12-04T10:05:00Z",
                },
              ],
            },
          },
        },
      },
    ],
  },
  ...over,
});
const reader = (g: ReturnType<typeof gql>, mayCall = () => true) =>
  githubPrSource({ query: g.query, repo: "o/r", base: "next/queue", mayCall });

describe("issue 2264: the OK is the review-ok contract", () => {
  it("first line, the full sha, equal to the head", () => {
    expect(reviewOkNamesHead(`Reviewer OK: ${HEAD}`, HEAD)).toBe(true);
    expect(reviewOkNamesHead(`Reviewer OK: ${HEAD}\nmore`, HEAD)).toBe(true);
    expect(reviewOkNamesHead(`Reviewer OK: ${HEAD.slice(0, 12)}`, HEAD)).toBe(
      false,
    );
    expect(reviewOkNamesHead(`Reviewer OK: ${"b".repeat(40)}`, HEAD)).toBe(
      false,
    );
    expect(reviewOkNamesHead(`note\nReviewer OK: ${HEAD}`, HEAD)).toBe(false);
  });
});

describe("issue 2264: the GitHub reader of OK'd, green, unmerged PRs", () => {
  it("reads an OK'd green PR as a step with its merge line", async () => {
    expect(await reader(gql([prNode()]))()).toEqual({
      ok: true,
      facts: [
        {
          id: "7",
          owner: "w7",
          since: Date.parse("2026-12-04T10:05:00Z"),
          line: "gh pr merge 7 --auto --merge",
        },
      ],
    });
  });
  it("skips a red ci-ok, an OK for another head, and an OK from outside the team", async () => {
    const red = prNode();
    (
      red.commits.nodes[0].commit.statusCheckRollup.contexts.nodes[0] as {
        conclusion: string;
      }
    ).conclusion = "FAILURE";
    const other = prNode({ headRefOid: "c".repeat(40) });
    const stranger = prNode();
    stranger.comments.nodes[0].authorAssociation = "NONE";
    expect(await reader(gql([red, other, stranger]))()).toEqual({
      ok: true,
      facts: [],
    });
  });
  it("is one call per tick, whatever the number of PRs", async () => {
    const many = Array.from({ length: PR_PAGE }, (_, i) =>
      prNode({ number: i + 1 }),
    );
    const g = gql(many);
    const r = await reader(g)();
    expect(g.calls).toHaveLength(1);
    expect(r.ok && r.facts.length).toBe(PR_PAGE);
  });
  it("is unknown when GitHub fails, errors, or the watcher is paused, and a pause makes no call", async () => {
    expect(
      await githubPrSource({
        query: async () => ({ status: 403, headers: {}, body: null }),
        repo: "o/r",
        base: "next/queue",
        mayCall: () => true,
      })(),
    ).toEqual({ ok: false });
    expect(
      await githubPrSource({
        query: async () => ({
          status: 200,
          headers: {},
          body: { errors: [{}] },
        }),
        repo: "o/r",
        base: "next/queue",
        mayCall: () => true,
      })(),
    ).toEqual({ ok: false });
    const g = gql([]);
    expect(await reader(g, () => false)()).toEqual({ ok: false });
    expect(g.calls).toHaveLength(0);
  });
});

describe("issue 2264: the watch tick", () => {
  it("alerts once for a stalled OK'd PR, nothing when the Coach is off or the watcher is paused", async () => {
    const { stuckTick } = await import("../../../src/coach/stuck-watch.js");
    const { COACH_DEFAULTS } = await import("../../../src/coach/settings.js");
    const g = gql([prNode()]);
    const b = bell();
    const d = {
      stateDir: tmp(),
      settings: () => ({
        ...COACH_DEFAULTS,
        findings: { ...COACH_DEFAULTS.findings },
        judge: { ...COACH_DEFAULTS.judge },
      }),
      repos: () => ["o/r"],
      query: g.query,
      mayCall: () => true,
      bell: () => b,
      now: () => NOW,
    };
    expect((await stuckTick(d)).sent).toBe(1);
    expect((await stuckTick(d)).sent).toBe(0);
    expect(g.calls).toHaveLength(2);
    expect(
      (
        await stuckTick({
          ...d,
          stateDir: tmp(),
          settings: () => ({ ...d.settings(), enabled: false }),
        })
      ).sent,
    ).toBe(0);
    expect(
      (await stuckTick({ ...d, stateDir: tmp(), mayCall: () => false })).sent,
    ).toBe(0);
    expect(b.items).toHaveLength(1);
  });
});
