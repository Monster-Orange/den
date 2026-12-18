import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  ASK_NO_ANSWER_MS,
  liveDens,
  sendAsk,
  type AskRecord,
} from "../../../src/shared/den-ask/store.js";
import {
  DenAskWatch,
  answerAsk,
  type AskLog,
} from "../../../src/shared/den-ask/watch.js";

const tmps: string[] = [];
let d: string;
beforeEach(() => {
  d = fs.mkdtempSync(path.join(os.tmpdir(), "den-ask-watch-"));
  tmps.push(d);
});
afterEach(() => {
  for (const x of tmps.splice(0))
    fs.rmSync(x, { recursive: true, force: true });
});

const ask: AskRecord = {
  id: "a1",
  from: { den: "mine", agent: "w1", project: "den" },
  to: { den: "release", project: "checker", lead: "lead-1" },
  text: "stop the dev.2 run and start dev.3",
  why: "dev.3 waits behind dev.2",
  at: 0,
};

function rig(den: string, opts: { accepts?: boolean; running?: boolean } = {}) {
  const typed: { agent: string; text: string }[] = [];
  const logs: AskLog[] = [];
  let now = 1_000;
  const w = new DenAskWatch({
    dir: d,
    den,
    now: () => now,
    facts: () => [
      {
        project: "checker",
        lead: "lead-1",
        running: opts.running ?? true,
      },
    ],
    accepts: () => opts.accepts ?? true,
    settingLink: "https://den.example.test/settings?q=den_ask",
    type: async (agent, text) => {
      typed.push({ agent, text });
      return true;
    },
    log: (l) => logs.push(l),
  });
  return {
    w,
    typed,
    logs,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe("issue 2978: a Den publishes itself while it runs", () => {
  it("a tick publishes the Den's projects, leads and whether each lead runs", async () => {
    const r = rig("release");
    await r.w.tick();
    expect(liveDens(d, 1_000)).toEqual([
      {
        den: "release",
        projects: [{ project: "checker", lead: "lead-1", running: true }],
        at: 1_000,
      },
    ]);
  });
});

describe("issue 2978: the receiving Den", () => {
  it("types the ask into the project's lead with the ask id and the asker, and logs it", async () => {
    sendAsk(d, ask);
    const r = rig("release");
    await r.w.tick();
    expect(r.typed).toHaveLength(1);
    expect(r.typed[0]!.agent).toBe("lead-1");
    expect(r.typed[0]!.text).toContain("a1");
    expect(r.typed[0]!.text).toContain("mine");
    expect(r.typed[0]!.text).toContain("w1");
    expect(r.typed[0]!.text).toContain(ask.text);
    expect(r.logs.map((l) => l.code)).toEqual(["ask_delivered"]);
    await r.w.tick();
    expect(r.typed).toHaveLength(1);
  });

  it("with the setting off, refuses with refused_by_setting and the link to the setting; types nothing", async () => {
    sendAsk(d, ask);
    const r = rig("release", { accepts: false });
    await r.w.tick();
    expect(r.typed).toEqual([]);
    expect(r.logs.map((l) => l.code)).toEqual(["ask_refused"]);
    const asker = rig("mine");
    await asker.w.tick();
    expect(asker.typed).toHaveLength(1);
    expect(asker.typed[0]!.agent).toBe("w1");
    expect(asker.typed[0]!.text).toContain("refused_by_setting");
    expect(asker.typed[0]!.text).toContain(
      "https://den.example.test/settings?q=den_ask",
    );
  });

  it("a lead that is not running at delivery: the asker gets lead_not_running", async () => {
    sendAsk(d, ask);
    const r = rig("release", { running: false });
    await r.w.tick();
    expect(r.typed).toEqual([]);
    const asker = rig("mine");
    await asker.w.tick();
    expect(asker.typed[0]!.text).toContain("lead_not_running");
  });

  it("an ask for a project this Den no longer has: the asker gets no_such_project", async () => {
    sendAsk(d, { ...ask, to: { ...ask.to, project: "gone" } });
    const r = rig("release");
    await r.w.tick();
    const asker = rig("mine");
    await asker.w.tick();
    expect(asker.typed[0]!.text).toContain("no_such_project");
  });
});

describe("issue 2978: the answer comes back to the asker", () => {
  it("the lead's answer is typed into the asking agent, and the pending ask is cleared", async () => {
    sendAsk(d, ask);
    const lead = rig("release");
    await lead.w.tick();
    const res = answerAsk(d, {
      den: "release",
      agent: "lead-1",
      id: "a1",
      outcome: "done",
      text: "dev.3 is running",
      now: 2_000,
    });
    expect(res).toEqual({ ok: true });
    const asker = rig("mine");
    await asker.w.tick();
    expect(asker.typed).toHaveLength(1);
    expect(asker.typed[0]!.agent).toBe("w1");
    expect(asker.typed[0]!.text).toContain("a1");
    expect(asker.typed[0]!.text).toContain("done");
    expect(asker.typed[0]!.text).toContain("dev.3 is running");
    expect(asker.logs.map((l) => l.code)).toEqual(["ask_answered"]);
    asker.advance(ASK_NO_ANSWER_MS * 2);
    await asker.w.tick();
    expect(asker.typed).toHaveLength(1);
  });

  it("only the lead that got the ask can answer it: not_your_ask", async () => {
    sendAsk(d, ask);
    await rig("release").w.tick();
    expect(
      answerAsk(d, {
        den: "release",
        agent: "someone-else",
        id: "a1",
        outcome: "done",
        text: "x",
        now: 1,
      }),
    ).toEqual({ ok: false, code: "not_your_ask" });
  });

  it("an ask id this Den never delivered: unknown_ask", () => {
    expect(
      answerAsk(d, {
        den: "release",
        agent: "lead-1",
        id: "zzz",
        outcome: "done",
        text: "x",
        now: 1,
      }),
    ).toEqual({ ok: false, code: "unknown_ask" });
  });

  it("no answer within 30 minutes: the asker is told no_answer once", async () => {
    sendAsk(d, { ...ask, at: 1_000 });
    const asker = rig("mine");
    await asker.w.tick();
    expect(asker.typed).toEqual([]);
    asker.advance(ASK_NO_ANSWER_MS - 1);
    await asker.w.tick();
    expect(asker.typed).toEqual([]);
    asker.advance(2);
    await asker.w.tick();
    expect(asker.typed).toHaveLength(1);
    expect(asker.typed[0]!.text).toContain("no_answer");
    expect(asker.typed[0]!.text).toContain("a1");
    expect(asker.logs.map((l) => l.code)).toEqual(["ask_no_answer"]);
    await asker.w.tick();
    expect(asker.typed).toHaveLength(1);
  });
});
