import { describe, expect, it } from "@jest/globals";
import {
  restartAllAnswer,
  restartAllText,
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
