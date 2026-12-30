import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as path from "path";

const ROOT = path.resolve(__dirname, "../../..");

interface Row {
  clause: string;
  ok: boolean | null;
  skip?: string;
  detail?: string;
}

function rows(result: unknown): Row[] {
  const js = `
    const g = await import("./gate/1407.mjs");
    console.log(JSON.stringify(g.expect([{ cell: { browser: "chromium", width: 1280 }, result: ${JSON.stringify(result)} }])));`;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", js], {
    cwd: ROOT,
    encoding: "utf-8",
    timeout: 30_000,
  });
  if (r.status !== 0) throw new Error(r.stderr || `exit ${r.status}`);
  return JSON.parse(r.stdout.trim().split("\n").pop()!) as Row[];
}

const good = {
  status: 202,
  stale: ["g1407-idle", "g1407-job"],
  agents: [
    { id: "g1407-idle", workspace: "gate-1407", state: "now" },
    {
      id: "g1407-job",
      workspace: "gate-1407",
      state: "job",
      job: { command: "sleep 270; :", minutes: 0 },
    },
  ],
  before: {
    idle: { session: "s1", hasConversation: true },
    job: { session: "s2" },
  },
  idleBackMs: 4000,
  idleAfter: { session: "s3", sameConversation: true, denVersion: "9.9.9" },
  jobSameSession: true,
  jobAliveAfter: true,
  page: {
    rowSeen: true,
    state: "job",
    line: "g1407-page: waiting: a background job (sleep 270; :, 0 min).",
    now: 1,
    nowMs: 2000,
  },
  nowBy: "api",
  nowMs: 3000,
  jobAliveEnd: false,
};

describe("gate/1407.mjs: what it writes", () => {
  it("a page error's sign-in link shows without its code", () => {
    const rows3 = rows({
      ...good,
      page: {
        error:
          "page.goto: net::ERR_CONNECTION_REFUSED at http://127.0.0.1:5/auth?fixture=SECRETCODE123&next=%2F",
      },
    });
    expect(JSON.stringify(rows3).includes("SECRETCODE123")).toBe(false);
  });
});

describe("gate/1407.mjs: a restart answers per agent", () => {
  it("names the items it proves", async () => {
    const r = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `const g = await import("./gate/1407.mjs"); console.log(JSON.stringify({ items: g.items, n: g.clauses.length }));`,
      ],
      { timeout: 90_000, killSignal: "SIGKILL", cwd: ROOT, encoding: "utf-8" },
    );
    expect(JSON.parse(r.stdout.trim())).toEqual({ items: [1407], n: 4 });
  });

  it("a Den that answers per agent passes every row", () => {
    expect(rows(good).map((r) => r.ok)).toEqual([true, true, true, true]);
  });

  it("a silent wait on the job fails rows 2 and 3", () => {
    const silent = {
      ...good,
      agents: [
        good.agents[0],
        { id: "g1407-job", workspace: "gate-1407", state: "turn" },
      ],
      page: {
        rowSeen: true,
        state: "turn",
        line: "g1407-page: restarts when its turn ends",
        now: 0,
      },
    };
    expect(rows(silent).map((r) => r.ok)).toEqual([true, false, false, true]);
  });

  it("a row that never shows its button names the rows the page had", () => {
    const missing = {
      ...good,
      page: {
        rowSeen: false,
        rows: [
          {
            id: "left-over-101",
            state: "running",
            stale: null,
            restarting: false,
            button: false,
          },
        ],
      },
    };
    const r = rows(missing);
    expect(r.map((x) => x.ok)).toEqual([true, true, false, true]);
    expect(r[2].detail).toContain("left-over-101");
  });

  it("reads each agent row's id, state, stale tag and button, and takes a picture", () => {
    const js = `
      const g = await import("./gate/1407.mjs");
      const el = (attrs, kids) => ({
        getAttribute: (k) => attrs[k] ?? null,
        querySelector: (q) => kids[q] ?? null,
      });
      const els = [
        el({ "data-agent": "a1", "data-state": "running" }, {
          "[data-mcp-stale]": el({ "data-mcp-stale": "den" }, {}),
          '[data-act="tools-restart"]': el({}, {}),
        }),
        el({ "data-agent": "a2", "data-state": "stopped" }, {
          "[data-tools-restarting]": el({}, {}),
        }),
      ];
      const shots = [];
      const ctx = { shotOf: async (_p, name) => shots.push(name) };
      const p = { $$eval: async (_q, f) => f(els) };
      const seen = await g.rowEvidence(ctx, p);
      const broken = await g.rowEvidence(
        { shotOf: async () => { throw new Error("no shot"); } },
        { $$eval: async () => { throw new Error("page closed"); } },
      );
      console.log(JSON.stringify({ seen, shots, broken }));`;
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", js], {
      cwd: ROOT,
      encoding: "utf-8",
      timeout: 30_000,
    });
    expect(JSON.parse(r.stdout.trim().split("\n").pop() || "null")).toEqual({
      seen: [
        {
          id: "a1",
          state: "running",
          stale: "den",
          restarting: false,
          button: true,
        },
        {
          id: "a2",
          state: "stopped",
          stale: null,
          restarting: true,
          button: false,
        },
      ],
      shots: ["1407-row-missing"],
      broken: null,
    });
  });

  it("a new conversation fails row 1", () => {
    const lost = {
      ...good,
      idleAfter: { ...good.idleAfter, sameConversation: false },
    };
    expect(rows(lost)[0].ok).toBe(false);
  });

  it("the bed's page has no background job: only row 3 skips, by name", () => {
    const r = rows({ ...good, page: { skip: "needs-background-job" } });
    expect(r.map((x) => x.ok)).toEqual([true, true, null, true]);
    expect(r[2].skip).toBe("needs-background-job");
  });

  it("no den2, or no background shell: every row skips by name", () => {
    expect(rows({ skip: "needs-den2" }).map((r) => r.skip)).toEqual(
      Array(4).fill("needs-den2"),
    );
    expect(
      rows({ skip: "needs-background-job", bg: 409 }).map((r) => r.skip),
    ).toEqual(Array(4).fill("needs-background-job"));
  });
});
