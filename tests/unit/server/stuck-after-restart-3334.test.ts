import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import { NotificationStore } from "../../../src/notifications/notifications";
import {
  STUCK_SUBJECT,
  StuckDialogs,
  type ScreenSeen,
} from "../../../src/notifications/stuck-dialogs";
import { screenReadiness } from "../../../src/agents/screen-dialog";
import { denClaude } from "../../../src/shared/agents/den-claude";
import { agentPagePath } from "../../../src/shared/agent-links";

const RULE = "─".repeat(40);
const HEAD = "This session is 9h 31m old and 336.6k tokens.";
const ASK = "How should it continue?";
const FIRST = "Resume from summary";
const SECOND = "Resume full session as-is";
const FOOTER = "Esc to cancel";
const DIALOG = [
  "● hi",
  RULE,
  ` ${HEAD}`,
  "",
  ` ${ASK}`,
  "",
  ` ❯ 1. ${FIRST}`,
  `   2. ${SECOND}`,
  "",
  ` Enter to confirm · ${FOOTER}`,
  "",
].join("\r\n");
const IDLE = `● Done.\r\n${RULE}\r\n❯ \r\n${RULE}\r\n  ? for shortcuts\r\n`;
const LOADING = " Claude Code\r\n\r\n Loading the conversation…\r\n";

let dir = "";
let clock = 0;
let seen: ScreenSeen[] = [];
let told: { agent: string; words: string }[] = [];
let leadUp = true;

const screen = (agent: string, text: string): ScreenSeen => ({
  agent,
  workspace: "north",
  name: agent.toUpperCase(),
  screen: text,
  rt: denClaude,
});

function mk() {
  const store = new NotificationStore(dir, () => new Date(clock));
  const watch = new StuckDialogs({
    store,
    now: () => clock,
    minutes: () => 5,
    screens: async () => seen,
    tellLead: async (agent, _workspace, _name, words) => {
      if (leadUp) told.push({ agent, words });
      return leadUp;
    },
  });
  const rows = () => store.list().filter((n) => n.subject === STUCK_SUBJECT);
  const after = async (minutes: number) => {
    clock += minutes * 60_000;
    await watch.check();
  };
  return { rows, after };
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-3334-"));
  clock = Date.parse("2026-12-21T08:00:00Z");
  seen = [];
  told = [];
  leadUp = true;
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("issue 3334: a restarted agent on a dialog", () => {
  it("has the question and the choices in its bell entry, with its terminal", async () => {
    const { rows, after } = mk();
    seen = [screen("builder", DIALOG)];
    await after(0);
    await after(5);
    expect(rows()).toHaveLength(1);
    const line = String(rows()[0].msg?.vars?.line);
    for (const part of [HEAD, ASK, FIRST, SECOND]) expect(line).toContain(part);
    expect(line).not.toContain(FOOTER);
    expect(rows()[0].link).toBe(agentPagePath("north", "builder"));
    expect(rows()[0].links?.[0]?.label).toContain(SECOND);
  });

  it("tells the lead once per dialog, not once per check", async () => {
    const { after } = mk();
    seen = [screen("builder", DIALOG)];
    await after(0);
    expect(told).toEqual([]);
    await after(5);
    await after(1);
    await after(1);
    expect(told.map((t) => t.agent)).toEqual(["builder"]);
    expect(told[0]?.words).toContain(SECOND);
    seen = [screen("builder", IDLE)];
    await after(1);
    seen = [screen("builder", DIALOG)];
    await after(1);
    await after(5);
    expect(told).toHaveLength(2);
  });

  it("tells a lead that comes up later, and not again after Den restarts", async () => {
    const first = mk();
    leadUp = false;
    seen = [screen("builder", DIALOG)];
    await first.after(0);
    await first.after(5);
    expect(told).toEqual([]);
    leadUp = true;
    await first.after(1);
    expect(told).toHaveLength(1);
    const second = mk();
    await second.after(1);
    expect(told).toHaveLength(1);
  });

  it("raises nothing for an agent that is only slow to start", async () => {
    const { rows, after } = mk();
    seen = [screen("builder", LOADING)];
    await after(0);
    await after(10);
    expect(rows()).toEqual([]);
    expect(told).toEqual([]);
  });

  it("reads a screen as ready, on a dialog, or still starting", () => {
    expect(screenReadiness(IDLE, "den-claude")).toBe("ready");
    expect(screenReadiness(DIALOG, "den-claude")).toBe("dialog");
    expect(screenReadiness(LOADING, "den-claude")).toBe("starting");
    expect(screenReadiness("", "den-claude")).toBe("starting");
    expect(screenReadiness(LOADING, "codex")).toBe("ready");
  });
});
