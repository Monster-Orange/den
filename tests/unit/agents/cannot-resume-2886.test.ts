import { afterEach, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import {
  resolveAgentsDeps,
  resumeAgent,
  startAgent,
} from "../../../src/agents/agent-ops.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { readRecord } from "../../../src/shared/agents/records.js";
import { cannotResumeWords, runtimeName } from "../../../src/shared/agents/cannot-resume.js";
import { createOutbox, type OutboxState } from "../../../src/outbox/outbox.js";
import { typingDeps } from "../../../src/outbox/typing-deps.js";
import { typingRoute } from "../../../src/outbox/typing-route.js";
import { goneBell, GoneList } from "../../../src/hub-link/hub-delivery-gone.js";
import { DEN_CLAUDE_CATALOG } from "../../../src/shared/agents/den-claude.js";
import { failureNotice } from "../../../src/outbox/notice.js";
import { runtimeGone } from "../../../src/agents/runtime-gone.js";
import { resetInteractivePath } from "../../../src/shared/agents/runtime-search.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

afterEach(() => {
  jest.restoreAllMocks();
  resetInteractivePath();
  return cleanupRigs();
});

async function stopped(r: Rig): Promise<void> {
  resetInteractivePath();
  await startAgent(resolveAgentsDeps(r.deps), {
    workspace: "north",
    persona: "planner",
  });
  expect(await cmdAgents(["stop", "planner"], r.deps)).toBe(0);
  r.made[0]!.exit(0);
  await settle();
}

const resume = (r: Rig) =>
  resumeAgent(resolveAgentsDeps(r.deps), "planner").then(
    () => "resumed",
    () => "refused",
  );

const later = () => {
  const real = Date.now.bind(Date);
  let skew = 0;
  jest.spyOn(Date, "now").mockImplementation(() => real() + skew);
  return (ms: number) => void (skew += ms);
};

const box = (r: Rig) => {
  let saved: OutboxState = {};
  let n = 0;
  const agent = { state: "stopped" as "stopped" | "idle" };
  const typed: string[] = [];
  const outbox = createOutbox({
    store: {
      load: () => structuredClone(saved),
      save: (next: OutboxState) => void (saved = structuredClone(next)),
    },
    routes: [
      typingRoute({
        ...typingDeps(resolveAgentsDeps(r.deps)),
        state: async () => agent.state,
        hasDraft: () => false,
        waitingOnPerson: async () => null,
        type: async (_a: string, text: string) => {
          typed.push(text);
          return true;
        },
      }),
    ],
    newId: () => `m${++n}`,
  });
  return {
    agent,
    typed,
    send: async (text: string) => {
      const id = outbox.send("planner", text, { kind: "den" });
      await outbox.tick("planner");
      return id;
    },
    tick: () => outbox.tick("planner"),
    of: (id: string) => outbox.status("planner").find((m) => m.id === id)!,
  };
};

const removed = (r: Rig) => {
  const script = fs.readFileSync(r.claude, "utf-8");
  fs.rmSync(r.claude);
  return () => fs.writeFileSync(r.claude, script, { mode: 0o755 });
};

const words = (r: Rig) =>
  cannotResumeWords(
    runtimeName(readRecord(resolveAgentsDeps(r.deps).stateDir(), "planner")!),
  );

describe("issue 2886: messages for a stopped agent whose runtime is gone", () => {
  it("fail with the reason after two looks, with no resume pressed", async () => {
    const r = await rig();
    await stopped(r);
    removed(r);
    const pass = later();
    const b = box(r);
    const id = await b.send("one");
    expect(b.of(id).state).toBe("waiting");
    pass(61_000);
    await b.tick();
    expect(b.of(id)).toMatchObject({ state: "failed", detail: words(r) });
    expect(failureNotice("planner", b.of(id))).toContain(words(r));
  });

  it("wait when one look misses it and the next finds it", async () => {
    const r = await rig();
    await stopped(r);
    const restore = removed(r);
    const pass = later();
    const b = box(r);
    const id = await b.send("one");
    restore();
    pass(61_000);
    await b.tick();
    removed(r);
    pass(61_000);
    await b.tick();
    expect(b.of(id).state).toBe("waiting");
  });

  it("wait when the runtime is there", async () => {
    const r = await rig();
    await stopped(r);
    const pass = later();
    const b = box(r);
    const id = await b.send("one");
    pass(61_000);
    await b.tick();
    expect(b.of(id).state).toBe("waiting");
  });

  it("wait when an upgrade moved the runtime to a new shell PATH", async () => {
    const r = await rig();
    await stopped(r);
    resetInteractivePath();
    const bin = path.dirname(r.claude);
    const listed = path.join(bin, "shell-path");
    const shell = path.join(bin, "fake-shell");
    fs.writeFileSync(listed, bin);
    fs.writeFileSync(
      shell,
      `#!/bin/sh\nprintf '__DEN_PATH_BEGIN__%s__DEN_PATH_END__' "$(cat '${listed}')"\n`,
      { mode: 0o755 },
    );
    r.deps.env = { ...r.deps.env, DEN_LOGIN_SHELL: shell };
    const pass = later();
    const b = box(r);
    const id = await b.send("one");
    const upgraded = path.join(bin, "upgraded");
    fs.mkdirSync(upgraded);
    fs.renameSync(r.claude, path.join(upgraded, path.basename(r.claude)));
    fs.writeFileSync(listed, upgraded);
    await b.tick();
    pass(61_000);
    await b.tick();
    expect(b.of(id).state).toBe("waiting");
  });

  it("wait when the lookup itself failed", async () => {
    const r = await rig();
    await stopped(r);
    resetInteractivePath();
    r.deps.env = { ...r.deps.env, DEN_LOGIN_SHELL: "/usr/bin/false" };
    removed(r);
    const pass = later();
    const b = box(r);
    const id = await b.send("one");
    pass(61_000);
    await b.tick();
    expect(b.of(id).state).toBe("waiting");
  });

  it("are typed when sent again right after the runtime is back", async () => {
    const r = await rig();
    await stopped(r);
    const restore = removed(r);
    const pass = later();
    const b = box(r);
    await b.send("one");
    pass(61_000);
    await b.tick();
    restore();
    b.agent.state = "idle";
    pass(20_000);
    const id = await b.send("two");
    expect(b.of(id).state).not.toBe("failed");
    expect(b.typed.some((t) => t.includes("two"))).toBe(true);
  });

  it("wait after a resume refused earlier, once the runtime is back", async () => {
    const r = await rig();
    await stopped(r);
    const restore = removed(r);
    expect(await resume(r)).toBe("refused");
    restore();
    const pass = later();
    const b = box(r);
    const id = await b.send("one");
    pass(61_000);
    await b.tick();
    expect(b.of(id).state).toBe("waiting");
  });

  it("never fail an agent that isn't stopped", async () => {
    const gone = new GoneList(async () => "ok" as const);
    expect(gone.lost("idle", true)).toBeNull();
    expect(gone.lost("stopped", true)).toBe("cannot_resume");
    expect(gone.lost("stopped", false)).toBeNull();
  });

  it("start counting again after the agent ran in between", async () => {
    const r = await rig();
    await stopped(r);
    const restore = removed(r);
    const pass = later();
    const d = resolveAgentsDeps(r.deps);
    expect(await runtimeGone(d, "planner")).toBe(false);
    restore();
    expect(await resume(r)).toBe("resumed");
    expect(await cmdAgents(["stop", "planner"], r.deps)).toBe(0);
    r.made.at(-1)!.exit(0);
    await settle();
    removed(r);
    pass(61_000);
    expect(await runtimeGone(d, "planner")).toBe(false);
  });
});

describe("issue 2886: the bell for a real den-claude record", () => {
  it("names the runtime and opens its setting", async () => {
    const r = await rig();
    await stopped(r);
    fs.rmSync(r.claude);
    const rec = readRecord(
      resolveAgentsDeps(r.deps).stateDir(),
      "planner",
    )!;
    expect(rec.runtime).toBe("den-claude");
    const added: { msg: unknown; link: string }[] = [];
    goneBell("planner", 1, "cannot_resume", {
      store: {
        add: (n: unknown) => added.push(n as (typeof added)[number]),
      } as never,
      recOf: () => rec,
    });
    expect(added[0]).toMatchObject({
      msg: {
        key: "bell.m.deliveryGone.cannot_resume",
        vars: { runtime: DEN_CLAUDE_CATALOG.name },
      },
      link: "/settings?runtime=den-claude#agents.runtimes",
    });
  });
});
