import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import {
  restartAllAnswer,
  restartAllText,
  restartLine,
  followRestarts,
} from "../../../src/updates/ui/restart-result.js";

const t = (k: string, v?: Record<string, unknown>) =>
  `[${k}${v ? ":" + Object.values(v).join(",") : ""}]`;

describe("issue 2878: Restart all always answers", () => {
  it("an empty answer says nothing needs a restart", () => {
    expect(restartAllAnswer({ pending: [], already: [] }, t)).toEqual({
      key: "rs.none",
      rows: [],
    });
    expect(restartAllAnswer(undefined, t).key).toBe("rs.none");
  });

  it("agents Den already queued show their own wait lines, with the run's progress", () => {
    const a = restartAllAnswer(
      {
        pending: [],
        already: [
          { id: "ana", workspace: "w", state: "turn" },
          { id: "bo", workspace: "w", state: "now" },
        ],
        run: { total: 2, done: 0 },
      },
      t,
    );
    expect(a.key).toBe("rs.barBusy");
    expect(a.vars).toEqual({ done: 0, total: 2 });
    expect(a.rows.map((r) => r.id)).toEqual(["ana", "bo"]);
  });

  it("paused for load: says so with how many are left, even when pressed", () => {
    const a = restartAllAnswer(
      {
        pending: [],
        already: [{ id: "ana", workspace: "w", state: "turn" }],
        run: { total: 3, done: 0 },
        wait: { why: "load", n: 3 },
      },
      t,
    );
    expect(a.key).toBe("rs.load");
    expect(a.vars).toEqual({ n: 3 });
  });

  it("queued now and already queued are both listed", () => {
    const a = restartAllAnswer(
      {
        pending: [{ id: "bo", workspace: "w" }],
        already: [{ id: "ana", workspace: "w", state: "turn" }],
        agents: [{ id: "bo", workspace: "w", state: "turn" }],
        run: { total: 2, done: 1 },
      },
      t,
    );
    expect(a.rows.map((r) => r.id).sort()).toEqual(["ana", "bo"]);
  });
});

describe("issue 2878: the line after a press says what happened to each agent", () => {
  const job = {
    id: "ana",
    workspace: "w",
    state: "job",
    job: { command: "npm run dev", minutes: 12 },
  };

  it("counts only the agents Den restarts, and gives the waiting one its own line", () => {
    const out = {
      pending: [],
      already: [{ id: "bo", workspace: "w", state: "turn" }],
      agents: [job],
      run: null,
    };
    expect(restartAllAnswer(out, t).vars).toEqual({ done: 0, total: 1 });
    expect(restartAllText(out, t)).toBe(
      "[rs.barBusy:0,1] [rs.job:ana,npm run dev,12]",
    );
  });

  it("when every agent waits for the person, there is no restart count", () => {
    const out = { pending: [], already: [], agents: [job], run: null };
    expect(restartAllText(out, t)).toBe("[rs.job:ana,npm run dev,12]");
  });

  it("with nothing queued and nothing waiting, it says no agents need a restart", () => {
    expect(restartAllText({ pending: [], already: [] }, t)).toBe("[rs.none]");
  });
});

describe("issue 2878: an idle queued agent has no turn to end", () => {
  it("a working agent keeps the turn line; an idle one gets its own", () => {
    expect(restartLine({ id: "ana", state: "turn" }, t)).toBe("[rs.turn:ana]");
    expect(restartLine({ id: "ana", state: "turn", idle: false }, t)).toBe(
      "[rs.turn:ana]",
    );
    expect(restartLine({ id: "ana", state: "turn", idle: true }, t)).toBe(
      "[rs.idle:ana]",
    );
  });

  it("every catalog has the idle line", () => {
    for (const f of ["en", "es", "ja"]) {
      const src = fs.readFileSync(
        path.join(__dirname, "../../../src/ui/server/public/i18n", `${f}.js`),
        "utf-8",
      );
      expect({ f, has: src.includes('"rs.idle"') }).toEqual({ f, has: true });
    }
  });
});

describe("issue 2878: refused agents and the load pause", () => {
  const job = (id: string) => ({
    id,
    workspace: "w",
    state: "job",
    job: { command: "npm run dev", minutes: 12 },
  });

  it("every agent refused: no restart count, even when the route also lists them as pending", () => {
    const out = {
      pending: [
        { id: "ana", workspace: "w" },
        { id: "bo", workspace: "w" },
      ],
      already: [],
      agents: [job("ana"), job("bo")],
      run: null,
    };
    expect(restartAllText(out, t)).toBe(
      "[rs.job:ana,npm run dev,12] [rs.job:bo,npm run dev,12]",
    );
  });

  it("one refused while paused for load: the load reason comes first", () => {
    const out = {
      pending: [],
      already: [],
      agents: [job("ana")],
      run: null,
      wait: { why: "load", n: 3 },
    };
    expect(restartAllText(out, t)).toBe(
      "[rs.load:3] [rs.job:ana,npm run dev,12]",
    );
  });

  it("the follow loop keeps polling with no agents while a wait is set, and ends when it clears", async () => {
    const answers = [
      { agents: [], run: null, wait: { why: "load", n: 5 } },
      { agents: [], run: null, wait: { why: "load", n: 5 } },
      { agents: [], run: null, wait: null },
    ];
    const seen: unknown[] = [];
    let polls = 0;
    await new Promise<void>((done) => {
      followRestarts({
        api: async () => answers[Math.min(polls++, answers.length - 1)],
        onRows: (_rows: unknown, _run: unknown, wait: unknown) =>
          void seen.push(wait),
        onEnd: () => done(),
        everyMs: 5,
      });
    });
    expect(seen).toEqual([{ why: "load", n: 5 }, { why: "load", n: 5 }, null]);
    expect(polls).toBe(3);
  });
});

describe("issue 2878: a newer page with an older server", () => {
  it("run set but no rows: the press shows the progress, not that nothing needs a restart", () => {
    const out = { pending: [], agents: [], run: { total: 16, done: 3 } };
    expect(restartAllText(out, t)).toBe("[rs.barBusy:3,16]");
    expect(restartAllAnswer(out, t).key).toBe("rs.barBusy");
  });
});
