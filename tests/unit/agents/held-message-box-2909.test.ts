import { describe, expect, it } from "@jest/globals";
import {
  StuckDialogs,
  type ScreenSeen,
} from "../../../src/notifications/stuck-dialogs";
import { denClaude } from "../../../src/shared/agents/den-claude";
import { dialogLine } from "../../../src/shared/agents/trust-prompt";
import { agentPagePath } from "../../../src/shared/agent-links";

const TITLE = "Held message from another session";
const CHOICE = "Deliver this message to Claude";
const BODY = "hello-from-bravo";
const HELD_BOX = [
  "────────────────────────────────────────────────────────────",
  " Held message from another session",
  " Another Claude session sent a message: from <peer> [verified pid 1] (peer claims name: sender)",
  " The sending session's permission mode class doesn't match this session's, so it wasn't delivered automatically.",
  " Message body (this is what will be delivered):",
  "╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌",
  ` ${BODY}`,
  "╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌",
  " Deliver by default: /config → Messaging → Messages from your other sessions",
  " ❯ Deny — drop it and tell the sender it was declined",
  `   ${CHOICE}`,
  " ctrl+x a to always deliver › · esc to cancel",
].join("\r\n");
const MIN = 60_000;

describe("issue 2909: the held peer message box, as Claude Code draws it", () => {
  it("is read as a dialog with the box's title line", () => {
    expect(dialogLine(HELD_BOX, denClaude)).toBe(TITLE);
  });

  it("is raised by the stuck check with the agent's link and name", async () => {
    const entries: Record<string, unknown>[] = [];
    let clock = 0;
    const store = {
      list: () => entries as never[],
      add: (n: Record<string, unknown>) => {
        entries.push({ ...n, id: String(entries.length) });
        return entries[entries.length - 1] as never;
      },
      remove: () => false,
      markRead: () => null,
    };
    const seen: ScreenSeen[] = [
      {
        agent: "a1",
        workspace: "north",
        name: "A1",
        screen: HELD_BOX,
        rt: denClaude,
      },
    ];
    const watch = new StuckDialogs({
      store: store as never,
      now: () => clock,
      minutes: () => 5,
      screens: async () => seen,
    });
    await watch.check();
    clock += 6 * MIN;
    await watch.check();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      kind: "waiting",
      link: agentPagePath("north", "a1"),
      msg: {
        key: "bell.m.stuckDialog",
        vars: { name: "A1", line: expect.stringContaining(TITLE) },
      },
    });
    const line = (entries[0] as { msg: { vars: { line: string } } }).msg.vars
      .line;
    expect(line).toContain(CHOICE);
    expect(line).not.toContain(BODY);
  });
});
