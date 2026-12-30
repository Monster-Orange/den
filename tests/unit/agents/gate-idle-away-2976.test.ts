import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  agentInputState,
  busyReasonOf,
  resolveAgentsDeps,
  typeIntoAgent,
} from "../../../src/agents/agent-ops.js";
import {
  draftPending,
  noteInput,
} from "../../../src/shared/agents/draft-input.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

afterEach(cleanupRigs);

const line = (o: unknown) => `${JSON.stringify(o)}\n`;
const at = () => new Date().toISOString();
const user = (content: string, extra: object = {}) =>
  line({
    type: "user",
    timestamp: at(),
    message: { role: "user", content },
    ...extra,
  });
const done = () =>
  line({
    type: "assistant",
    timestamp: at(),
    message: { role: "assistant", stop_reason: "end_turn", content: [] },
  });
const slashCommand = () =>
  user("<local-command-caveat>run locally</local-command-caveat>", {
    isMeta: true,
  }) +
  user("<command-name>/reload-plugins</command-name>") +
  line({
    type: "system",
    subtype: "local_command",
    timestamp: at(),
    content: "<local-command-stdout>Reloaded</local-command-stdout>",
  });

const tool = () =>
  line({
    type: "assistant",
    timestamp: at(),
    message: {
      role: "assistant",
      stop_reason: "tool_use",
      content: [{ type: "tool_use", name: "Bash", id: "t", input: {} }],
    },
  });
const systemRecord = (content: string) =>
  line({ type: "system", subtype: "local_command", timestamp: at(), content });
const systemCommand = () =>
  systemRecord("<command-name>/cost</command-name>") +
  systemRecord("<local-command-stdout>ok</local-command-stdout>");

async function started(r: Rig, transcript: () => string) {
  expect(
    await cmdAgents(
      ["start", "-w", "north", "--persona", "planner"],
      r.deps,
    ),
  ).toBe(0);
  await settle();
  const rec = JSON.parse(
    fs.readFileSync(path.join(r.stateDir, "agents", "planner.json"), "utf-8"),
  ) as { resumeToken: string; session: { id: string } };
  const claude = path.join(r.dir, "claude-config");
  const dir = path.join(claude, "projects", "-work");
  fs.mkdirSync(dir, { recursive: true });
  await new Promise((res) => setTimeout(res, 50));
  fs.writeFileSync(path.join(dir, `${rec.resumeToken}.jsonl`), transcript());
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: claude };
  return rec.session.id;
}

const state = (r: Rig) =>
  agentInputState(resolveAgentsDeps(r.deps), "planner");

describe("issue 2976: an idle agent at its prompt reads as idle", () => {
  it("after a slash command whose output is a system record", async () => {
    const r = await rig();
    await started(r, () => user("plan") + done() + slashCommand());
    r.made[0].emit("> ");
    expect(await state(r)).toBe("idle");
  }, 60_000);

  it("a slash command that starts a turn still reads busy", async () => {
    const r = await rig();
    await started(
      r,
      () =>
        user("plan") + done() + user("<command-name>/review</command-name>"),
    );
    r.made[0].emit("> ");
    expect(await state(r)).toBe("busy");
    expect(busyReasonOf("planner")).toBe("turn");
  }, 60_000);

  it.each<[string, () => string, string]>([
    [
      "during a running tool",
      () => user("plan") + tool() + systemCommand(),
      "busy",
    ],
    [
      "right after a command that starts a turn",
      () =>
        user("plan") +
        done() +
        user("<command-name>/review</command-name>") +
        systemCommand(),
      "busy",
    ],
    [
      "after a finished turn",
      () => user("plan") + done() + systemCommand(),
      "idle",
    ],
  ])(
    "a local command kept as two system records, %s",
    async (_name, transcript, want) => {
      const r = await rig();
      await started(r, transcript);
      r.made[0].emit("> ");
      expect(await state(r)).toBe(want);
    },
    60_000,
  );

  it("after a person's cleared draft, with a faint suggestion on the line", async () => {
    const r = await rig();
    const session = await started(r, () => user("plan") + done());
    noteInput(session, Buffer.from("ab"));
    r.made[0].emit("\x1b[2J\x1b[H> \x1b[2mcommit this\x1b[22m");
    await new Promise((res) => setTimeout(res, 700));
    expect(await state(r)).toBe("idle");
    expect(draftPending(session)).toBe(false);
  }, 60_000);

  it("a draft still on the line holds it", async () => {
    const r = await rig();
    const session = await started(r, () => user("plan") + done());
    noteInput(session, Buffer.from("ab"));
    r.made[0].emit("\x1b[2J\x1b[H> ab");
    await new Promise((res) => setTimeout(res, 700));
    expect(await state(r)).toBe("busy");
    expect(busyReasonOf("planner")).toBe("draft");
  }, 60_000);

  it.each([
    ["a pasted-text placeholder", "> [Pasted text #1 +12 lines]"],
    ["typed words before a faint completion", "> ab\x1b[2m and push\x1b[22m"],
  ])("%s still holds it", async (_name, box) => {
    const r = await rig();
    const session = await started(r, () => user("plan") + done());
    noteInput(session, Buffer.from("ab"));
    r.made[0].emit(`\x1b[2J\x1b[H${box}`);
    await new Promise((res) => setTimeout(res, 700));
    expect(await state(r)).toBe("busy");
    expect(busyReasonOf("planner")).toBe("draft");
  }, 60_000);

  it.each([
    "Do you want to proceed?\r\n❯ 1. Yes\r\n  2. No\r\n",
    "Which branch?\r\n❯ 1. main\r\n  2. next\r\n",
  ])("the skipped notice types nothing into an open dialog", async (screen) => {
    const r = await rig();
    await started(r, () => user("plan") + done());
    r.made[0].emit(`\x1b[2J\x1b[H${screen}`);
    await typeIntoAgent(resolveAgentsDeps(r.deps), "planner", "notice-2976", {
      onceId: "gate-skipped-cpu-1",
      onDraft: "refuse",
    });
    await settle();
    expect(Buffer.concat(r.made[0].writes).toString()).not.toContain(
      "notice-2976",
    );
  }, 60_000);
});
