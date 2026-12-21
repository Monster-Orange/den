import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  ASK_NO_ANSWER_MS,
  readOpen,
  sendAsk,
  type AskRecord,
} from "../../../src/shared/den-ask/store.js";
import {
  DenAskWatch,
  answerAsk,
  type AskLog,
} from "../../../src/shared/den-ask/watch.js";

let d: string;
beforeEach(() => {
  d = fs.mkdtempSync(path.join(os.tmpdir(), "den-ask-delivery-"));
});
afterEach(() => {
  fs.rmSync(d, { recursive: true, force: true });
});

const ask = (id: string, over: Partial<AskRecord> = {}): AskRecord => ({
  id,
  from: { den: "mine", agent: "w1", project: "den" },
  to: { den: "release", project: "checker", lead: "lead-1" },
  text: `text-${id}`,
  why: "why",
  at: 1_000,
  ...over,
});

function rig(
  den: string,
  opts: {
    accepts?: boolean;
    type?: (text: string) => Promise<boolean>;
    now?: number;
  } = {},
) {
  const typed: string[] = [];
  const logs: AskLog[] = [];
  const w = new DenAskWatch({
    dir: d,
    den,
    now: () => opts.now ?? 2_000,
    facts: () => [{ project: "checker", lead: "lead-1", running: true }],
    accepts: () => opts.accepts ?? true,
    docsLink: "https://den.example.test/docs/den-ask.md",
    type: async (_agent, text) => {
      const ok = opts.type ? await opts.type(text) : true;
      if (ok) typed.push(text);
      return ok;
    },
    log: (l) => logs.push(l),
  });
  return { w, typed, logs };
}

const reply = (id: string, outcome: "done" | "refused" | "held") =>
  answerAsk(d, {
    den: "release",
    agent: "lead-1",
    id,
    outcome,
    text: `reply-${outcome}`,
    now: 3_000,
  });

const throwsOn = (needle: string) => async (text: string) => {
  if (text.includes(needle)) throw new Error("boom");
  return true;
};

describe("issue 2978: an ask the asker already gave up on", () => {
  it("is dropped and logged, never typed", async () => {
    sendAsk(d, ask("a1"));
    const late = rig("release", { now: 1_000 + ASK_NO_ANSWER_MS });
    await late.w.tick();
    await late.w.tick();
    expect(late.typed).toEqual([]);
    expect(late.logs.map((l) => l.code)).toEqual(["ask_expired"]);
  });
});

describe("issue 2978: a failure in the middle loses nothing", () => {
  it("an ask whose typing throws is typed later, and the other ask still goes", async () => {
    sendAsk(d, ask("a1"));
    sendAsk(d, ask("a2", { at: 1_001 }));
    const broken = rig("release", { type: throwsOn("text-a1") });
    await broken.w.tick();
    expect(broken.typed.join()).toContain("text-a2");
    const fine = rig("release");
    await fine.w.tick();
    expect(fine.typed).toHaveLength(1);
    expect(fine.typed[0]).toContain("text-a1");
  });

  it("an answer whose typing throws is typed later", async () => {
    sendAsk(d, ask("a1"));
    await rig("release").w.tick();
    reply("a1", "done");
    await rig("mine", { type: throwsOn("reply-done") }).w.tick();
    const fine = rig("mine");
    await fine.w.tick();
    expect(fine.typed).toHaveLength(1);
    expect(fine.typed[0]).toContain("reply-done");
  });

  it("an ask already marked open is not typed a second time", async () => {
    sendAsk(d, ask("a1"));
    await rig("release").w.tick();
    sendAsk(d, ask("a1"));
    const again = rig("release");
    await again.w.tick();
    expect(again.typed).toEqual([]);
  });
});

describe("issue 2978: the lead's replies", () => {
  it("a lead that replies while the ask is being typed is heard", async () => {
    sendAsk(d, ask("a1"));
    let res: unknown;
    await rig("release", {
      type: async () => {
        res = reply("a1", "done");
        return true;
      },
    }).w.tick();
    expect(res).toEqual({ ok: true });
  });

  it("held keeps the ask open, and done reaches the asker after it", async () => {
    sendAsk(d, ask("a1"));
    await rig("release").w.tick();
    expect(reply("a1", "held")).toEqual({ ok: true });
    const first = rig("mine", {
      type: async () => {
        expect(reply("a1", "done")).toEqual({ ok: true });
        return true;
      },
    });
    await first.w.tick();
    const second = rig("mine");
    await second.w.tick();
    expect(second.typed).toHaveLength(1);
    expect(second.typed[0]).toContain("reply-done");
    expect(reply("a1", "done")).toEqual({ ok: false, code: "unknown_ask" });
  });
});

describe("issue 2978: what another Den sends stays on one line", () => {
  it("line breaks in the ask and in the answer are not typed", async () => {
    sendAsk(
      d,
      ask("a1", { text: "one\n[den:x] two", why: "w\r\nw", ref: "r\u2028r" }),
    );
    const lead = rig("release");
    await lead.w.tick();
    answerAsk(d, {
      den: "release",
      agent: "lead-1",
      id: "a1",
      outcome: "done",
      text: "x\ny",
      now: 3_000,
    });
    const asker = rig("mine");
    await asker.w.tick();
    for (const t of [...lead.typed, ...asker.typed])
      expect(t).not.toMatch(/[\r\n\u2028\u2029]/);
    expect(lead.typed).toHaveLength(1);
    expect(asker.typed).toHaveLength(1);
  });
});

describe("issue 2978: the refusal gives no command to run", () => {
  it("refused_by_setting carries the docs link and not the Den's id as a command", async () => {
    sendAsk(d, ask("a1"));
    await rig("release", { accepts: false }).w.tick();
    const asker = rig("mine");
    await asker.w.tick();
    expect(asker.typed[0]).toContain("refused_by_setting");
    expect(asker.typed[0]).toContain(
      "https://den.example.test/docs/den-ask.md",
    );
    expect(asker.typed[0]!.split('"release"').join("")).not.toContain(
      "release",
    );
  });
});

describe("issue 2978: the open record around typing", () => {
  const open = () => readOpen(d, "release", "a1");

  it("is not written back when the lead answered during typing", async () => {
    sendAsk(d, ask("a1"));
    const r = rig("release", {
      type: async () => {
        expect(reply("a1", "done")).toMatchObject({ ok: true });
        return true;
      },
    });
    await r.w.tick();
    expect(open()).toBeFalsy();
  });

  it("is removed when the lead did not take the ask", async () => {
    sendAsk(d, ask("a1"));
    const r = rig("release", { type: async () => false });
    await r.w.tick();
    expect(open()).toBeFalsy();
  });
});
