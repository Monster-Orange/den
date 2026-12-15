import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as yaml from "yaml";
import { describe, expect, it } from "@jest/globals";
import { COACH_DEFAULTS, userCoach } from "../../../src/coach/settings.js";
import {
  runSettingChange,
  type SettingChangeDeps,
} from "../../../src/ui/cli/setting-change.js";
import type { DenConfig, UserConfig } from "../../../src/shared/den-config.js";
import { stuckTick } from "../../../src/coach/stuck-watch.js";
import type { GhGraphql } from "../../../src/github/watch/gh-http.js";

const MIN = 60_000;
const NOW = Date.parse("2026-12-10T20:00:00Z");
const ago = (m: number) => new Date(NOW - m * MIN).toISOString();

const ctx = (context: string, state: string, minutes: number, extra = {}) => ({
  context,
  state,
  createdAt: ago(minutes),
  ...extra,
});

function setup(
  contexts: unknown[],
  o: { suites?: unknown[]; told?: boolean[] } = {},
) {
  const queries: string[] = [];
  const query: GhGraphql = async (q) => {
    queries.push(q);
    return {
      status: 200,
      headers: {},
      body: {
        data: {
          repository: {
            pullRequests: { nodes: [] },
            object: { text: JSON.stringify({ name: "@o/p" }) },
            refs: {
              nodes: [
                {
                  name: "v0.4.106-dev.1",
                  target: {
                    oid: "b".repeat(40),
                    committedDate: ago(120),
                    status: { contexts },
                  },
                },
              ],
            },
            defaultBranchRef: {
              target: { checkSuites: { nodes: o.suites ?? [] } },
            },
          },
        },
      },
    };
  };
  const items: {
    subject: string;
    msg?: { key: string; vars: Record<string, string | number> };
  }[] = [];
  const told: { repo: string; text: string }[] = [];
  const answers = [...(o.told ?? [])];
  const d = {
    stateDir: fs.mkdtempSync(path.join(os.tmpdir(), "ping-2477-")),
    settings: () => ({ ...COACH_DEFAULTS }),
    repos: () => ["o/p"],
    query,
    mayCall: () => true,
    bell: () => ({
      add: (n: (typeof items)[number]) => {
        items.push(n);
        return null;
      },
    }),
    tell: async (repo: string, text: string) => {
      told.push({ repo, text });
      return answers.shift() ?? true;
    },
    now: () => NOW,
    npm: async () => ({
      status: 200,
      etag: null,
      body: { "dist-tags": { latest: "0.4.105" }, time: {} },
    }),
  };
  const keys = () => items.map((i) => i.msg?.key);
  return { d, items, told, queries, keys };
}

const bed = (m: number) => ctx("release/bed", "SUCCESS", m);
const run = (minutes: number, status: string, conclusion: string | null) => ({
  createdAt: ago(minutes),
  updatedAt: ago(minutes),
  status,
  conclusion,
  workflowRun: { file: { path: ".github/workflows/release.yml" } },
});

describe("issue 2477 criterion 3: a refused step pings", () => {
  it("rings the bell and tells the coordinating session, with step, code and link", async () => {
    const w = setup([
      bed(10),
      ctx("release/promote", "FAILURE", 1, {
        description: "step=rel-branch code=rel-branch-differs",
        targetUrl: "https://example.test/run/7",
      }),
    ]);
    await stuckTick(w.d);
    expect(w.keys()).toEqual(["bell.m.stuckRefused"]);
    expect(w.items[0].msg?.vars).toMatchObject({
      id: "v0.4.106-dev.1",
      step: "rel-branch",
      code: "rel-branch-differs",
      line: "https://example.test/run/7",
    });
    expect(w.told).toHaveLength(1);
    expect(w.told[0].repo).toBe("o/p");
    for (const part of [
      "rel-branch-differs",
      "v0.4.106-dev.1",
      "https://example.test/run/7",
    ])
      expect(w.told[0].text).toContain(part);
    await stuckTick(w.d);
    expect(w.items).toHaveLength(1);
    expect(w.told).toHaveLength(1);
  });

  it("tells the session again until it takes the message", async () => {
    const w = setup([bed(20)], { told: [false, true] });
    for (let i = 0; i < 3; i++) await stuckTick(w.d);
    expect(w.told).toHaveLength(2);
    expect(w.items).toHaveLength(1);
  });

  it("reads the status description and link", async () => {
    const w = setup([]);
    await stuckTick(w.d);
    expect(w.queries[0]).toMatch(/contexts\{[^}]*description[^}]*targetUrl/);
    expect(w.queries[0]).toContain("checkSuites(last:");
  });
});

describe("issue 2477 criterion 4: no promote 15 minutes after a pass", () => {
  it("pings at 15 minutes and not before", async () => {
    const early = setup([bed(14)]);
    await stuckTick(early.d);
    expect(early.keys()).toEqual([]);
    const late = setup([bed(15)]);
    await stuckTick(late.d);
    expect(late.keys()).toEqual(["bell.m.stuckBed"]);
    expect(late.told).toHaveLength(1);
  });

  it.each([
    ["a run in progress", [], [run(5, "IN_PROGRESS", null)]],
    ["a fresh dispatch", [ctx("release/promote", "PENDING", 5)], []],
    ["a finished promote", [ctx("release/promote", "SUCCESS", 30)], []],
  ])("%s is a started promote", async (_n, extra, suites) => {
    const w = setup([bed(40), ...extra], { suites });
    await stuckTick(w.d);
    expect(w.keys()).toEqual([]);
  });

  it.each([
    [
      "a dispatch that went nowhere",
      [ctx("release/promote", "PENDING", 30)],
      [],
    ],
    ["a failed run", [], [run(5, "COMPLETED", "FAILURE")]],
  ])("%s still pings", async (_n, extra, suites) => {
    const w = setup([bed(40), ...extra], { suites });
    await stuckTick(w.d);
    expect(w.keys()).toEqual(["bell.m.stuckBed"]);
  });
});

describe("issue 2477: what the backstop watches, with Releases off", () => {
  it("watches a repo named in agents.coach.release_repos and tells the named agent", async () => {
    const w = setup([bed(20)]);
    const leads: (string | undefined)[] = [];
    await stuckTick({
      ...w.d,
      repos: () => [],
      settings: () => ({
        ...COACH_DEFAULTS,
        release_repos: ["o/p"],
        release_lead: "den-builder",
      }),
      tell: async (_repo, _text, lead) => {
        leads.push(lead);
        return true;
      },
    });
    expect(w.keys()).toEqual(["bell.m.stuckBed"]);
    expect(leads).toEqual(["den-builder"]);
  });

  const deps = (): SettingChangeDeps => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "set-2477-"));
    return {
      userFile: path.join(dir, "user.yml"),
      backupDir: path.join(dir, "backups"),
      denConfig: () => ({}) as DenConfig,
      audit: () => {},
      now: () => new Date(NOW).toISOString(),
    };
  };

  it.each([
    ["release_repos", ["o/p"]],
    ["release_lead", "den-builder"],
  ])("setting_change writes agents.coach.%s and Den reads it", (k, value) => {
    const d = deps();
    const r = runSettingChange(d, {
      key: `agents.coach.${k}`,
      value,
      reason: "r",
    });
    expect(r.ok).toBe(true);
    const u = yaml.parse(fs.readFileSync(d.userFile, "utf-8")) as UserConfig;
    expect(userCoach(undefined, u.agents?.coach, false)).toMatchObject({
      [k]: value,
    });
  });

  it.each([
    ["release_repos", ["no-slash"]],
    ["release_repos", "o/p"],
    ["release_lead", "two words"],
  ])("refuses agents.coach.%s = %j", (k, value) => {
    expect(
      runSettingChange(deps(), {
        key: `agents.coach.${k}`,
        value,
        reason: "r",
      }).ok,
    ).toBe(false);
  });
});

describe("issue 2477: a release.yml dry run is not a promote", () => {
  const published = (conclusion: string) => ({
    ...run(2, "COMPLETED", "SUCCESS"),
    checkRuns: { nodes: [{ conclusion }] },
  });

  it.each([
    ["SKIPPED", ["bell.m.stuckBed"]],
    ["SUCCESS", []],
  ])("a successful run whose publish job is %s", async (publish, keys) => {
    const w = setup([bed(30)], { suites: [published(publish)] });
    await stuckTick(w.d);
    expect(w.keys()).toEqual(keys);
    expect(w.queries[0]).toContain('checkName:"publish"');
  });
});
