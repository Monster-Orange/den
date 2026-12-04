import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { describe, expect, it } from "@jest/globals";
import {
  NO_SOURCE,
  collectSteps,
  githubPrSource,
  type SourceAnswer,
  type StepSources,
} from "../../../src/coach/steps.js";
import { checkStuck } from "../../../src/coach/stuck.js";
import type { GhGet } from "../../../src/github/watch/gh-http.js";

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
  it("an unknown source alerts nothing", async () => {
    const b = bell();
    await run(tmp(), sources({ pr_unmerged: NO_SOURCE }), NOW, b);
    expect(b.items).toHaveLength(0);
  });
});

describe("issue 2264: the GitHub reader of OK'd, green, unmerged PRs", () => {
  const head = "a".repeat(40);
  const answers =
    (over: Record<string, unknown> = {}): GhGet =>
    async (p) => {
      const body = (b: unknown) => ({ status: 200, headers: {}, body: b });
      if (p in over) return over[p] as never;
      if (p.includes("/pulls?"))
        return body([
          { number: 7, head: { sha: head }, user: { login: "w7" } },
        ]);
      if (p.includes("/comments"))
        return body([
          {
            body: `Reviewer OK: ${head.slice(0, 12)}`,
            created_at: "2026-12-04T10:00:00Z",
          },
        ]);
      return body({
        check_runs: [
          {
            name: "ci-ok",
            conclusion: "success",
            completed_at: "2026-12-04T10:05:00Z",
          },
        ],
      });
    };
  const src = (get: GhGet, mayCall = () => true) =>
    githubPrSource({ get, repo: "o/r", base: "next/queue", mayCall });
  it("reads an OK'd green PR as a step with its merge line", async () => {
    expect(await src(answers())()).toEqual({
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
  it("skips a PR with no green ci-ok or no OK naming its head", async () => {
    const red = answers({
      [`/repos/o/r/commits/${head}/check-runs?per_page=100`]: {
        status: 200,
        headers: {},
        body: { check_runs: [{ name: "ci-ok", conclusion: "failure" }] },
      },
    });
    expect(await src(red)()).toEqual({ ok: true, facts: [] });
    const other = answers({
      "/repos/o/r/issues/7/comments?per_page=100": {
        status: 200,
        headers: {},
        body: [
          {
            body: "Reviewer OK: bbbbbbbbbbbb",
            created_at: "2026-12-04T10:00:00Z",
          },
        ],
      },
    });
    expect(await src(other)()).toEqual({ ok: true, facts: [] });
  });
  it("is unknown when GitHub fails or the watcher budget is paused", async () => {
    expect(
      await src(async () => ({ status: 403, headers: {}, body: null }))(),
    ).toEqual({ ok: false });
    let called = 0;
    const get: GhGet = async () => {
      called++;
      return { status: 200, headers: {}, body: [] };
    };
    expect(await src(get, () => false)()).toEqual({ ok: false });
    expect(called).toBe(0);
  });
});

describe("issue 2264: the watch tick", () => {
  it("alerts once for a stalled OK'd PR, nothing when the Coach is off or sources are down", async () => {
    const { stuckTick } = await import("../../../src/coach/stuck-watch.js");
    const { COACH_DEFAULTS } = await import("../../../src/coach/settings.js");
    const head = "c".repeat(40);
    const get: GhGet = async (p) => ({
      status: 200,
      headers: {},
      body: p.includes("/pulls?")
        ? [{ number: 9, head: { sha: head }, user: { login: "w9" } }]
        : p.includes("/comments")
          ? [
              {
                body: `Reviewer OK: ${head}`,
                created_at: "2026-12-04T10:00:00Z",
              },
            ]
          : {
              check_runs: [
                {
                  name: "ci-ok",
                  conclusion: "success",
                  completed_at: "2026-12-04T10:05:00Z",
                },
              ],
            },
    });
    const dir = tmp();
    const b = bell();
    const d = {
      stateDir: dir,
      settings: () => ({
        ...COACH_DEFAULTS,
        findings: { ...COACH_DEFAULTS.findings },
        judge: { ...COACH_DEFAULTS.judge },
      }),
      repos: () => ["o/r"],
      get,
      mayCall: () => true,
      bell: () => b,
      now: () => NOW,
    };
    expect((await stuckTick(d)).sent).toBe(1);
    expect((await stuckTick(d)).sent).toBe(0);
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
