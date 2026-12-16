import { describe, expect, it } from "@jest/globals";
import {
  heldMessageLine,
  heldMessageOnScreen,
} from "../../../src/shared/agents/held-message";
import {
  StuckDialogs,
  type ScreenSeen,
} from "../../../src/notifications/stuck-dialogs";
import { denClaude } from "../../../src/shared/agents/den-claude";
import { agentPagePath } from "../../../src/shared/agent-links";

const RULE = "─".repeat(60);
const DASH = "╌".repeat(60);
const TITLE = "Held message from another session";
const HELD = [
  "⏺ Done.",
  "✻ Cooked for 0s",
  "∷ Held peer message (1 held). The sending session's permission mode class doesn't match this session's.",
  RULE,
  ` ${TITLE}`,
  " Another Claude session sent a message: from a peer session",
  " The sending session's permission mode class doesn't match this session's, so it wasn't delivered automatically.",
  " Message body (this is what will be delivered):",
  DASH,
  " hello",
  DASH,
  " Deliver by default: /config → Messaging → Messages from your other sessions",
  " ❯ Deny — drop it and tell the sender it was declined",
  "   Deliver this message to Claude",
  " ctrl+x a to always deliver › · esc to cancel",
].join("\r\n");
const IDLE = `⏺ Done.\r\n${RULE}\r\n❯ \r\n${RULE}\r\n  ⏵⏵ bypass permissions on\r\n`;
const AFTER = `${HELD}\r\n⏺ Delivered.\r\n${RULE}\r\n❯ \r\n${RULE}\r\n  ⏵⏵ bypass permissions on\r\n`;

describe("issue 2909: a held peer message on the screen", () => {
  it("is recognised on the held-message dialog", () => {
    expect(heldMessageOnScreen(HELD)).toBe(true);
    expect(heldMessageLine(HELD)).toBe(TITLE);
  });

  it("is not recognised at an idle prompt, or once the dialog is gone", () => {
    expect(heldMessageOnScreen(IDLE)).toBe(false);
    expect(heldMessageOnScreen("")).toBe(false);
    expect(heldMessageOnScreen(AFTER)).toBe(false);
    expect(heldMessageLine(IDLE)).toBeNull();
  });

  it("is not recognised when the words are only quoted in a reply", () => {
    const quoted = `⏺ The dialog said "${TITLE}" earlier.\r\n${IDLE}`;
    expect(heldMessageOnScreen(quoted)).toBe(false);
  });
});

describe("issue 2909: the stuck check raises a held message with no hooks", () => {
  it("raises one entry linking the agent's page", async () => {
    const entries: unknown[] = [];
    let clock = 0;
    const store = {
      list: () => entries as never[],
      add: (n: Record<string, unknown>) => {
        entries.push({ ...n, id: String(entries.length) });
        return entries.at(-1) as never;
      },
      remove: () => false,
      markRead: () => null,
    };
    const seen: ScreenSeen[] = [
      {
        agent: "a1",
        workspace: "north",
        name: "A1",
        screen: HELD,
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
    clock += 6 * 60_000;
    await watch.check();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      kind: "waiting",
      link: agentPagePath("north", "a1"),
      msg: { key: "bell.m.stuckDialog", vars: { name: "A1", line: TITLE } },
    });
  });
});
