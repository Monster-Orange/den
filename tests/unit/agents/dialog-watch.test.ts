import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import * as ops from "../../../src/agents/agent-ops.js";
import { dialogScreenRoute } from "../../../src/agents/dialog-routes.js";
import { dialogTick, forgetDialogs } from "../../../src/agents/dialog-watch.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  handleSessionList,
  listedSessions,
} from "../../../src/sessions/session-routes.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

afterEach(async () => {
  forgetDialogs();
  await cleanupRigs();
});

const QUESTION = "Switch to the new model?";
const CHOICES = ["Yes, switch", "No, stay"];
const DIALOG =
  `\x1b[2J\x1b[H${QUESTION}\r\n\r\n❯ 1. ${CHOICES[0]}\r\n  2. ${CHOICES[1]}\r\n` +
  "\r\nEnter to confirm · Esc to cancel\r\n";
const PROMPT = "\x1b[2J\x1b[H────────\r\n❯ \r\n────────\r\n";

const bell = (r: Rig): Array<Record<string, any>> => {
  const f = path.join(r.stateDir, "notifications.json");
  if (!fs.existsSync(f)) return [];
  return JSON.parse(fs.readFileSync(f, "utf-8")).items;
};
const groupNotes = (r: Rig) =>
  bell(r).filter((n) => String(n.subject).startsWith("record:dialog-"));

async function rows(r: Rig) {
  const c = await r.deps.connect!();
  const sessions = await c.list();
  c.close();
  return listedSessions(sessions, {
    stateDir: () => r.stateDir,
    dist: () => "acme",
    activeWorkspaces: () => ["north"],
  }).filter((x) => x.kind === "agent");
}

async function started(n: number) {
  const r = await rig();
  r.deps.env = {
    ...r.deps.env,
    CLAUDE_CONFIG_DIR: path.join(r.dir, "claude-config"),
  };
  for (const persona of ["be-dev", "planner", "reviewer"].slice(0, n))
    expect(
      await cmdAgents(["start", "-w", "north", "--persona", persona], r.deps),
    ).toBe(0);
  return { r, d: ops.resolveAgentsDeps(r.deps) };
}

const show = async (r: Rig, screen: string, which = r.made) => {
  for (const p of which) p.emit(screen);
  await settle();
};

describe("issue 2583: an open dialog shows on the row", () => {
  it("carries the text and choices, and waits on a dialog", async () => {
    const { r, d } = await started(1);
    await show(r, DIALOG);
    await dialogTick(d);
    const [row] = await rows(r);
    expect(row.waiting).toBe(true);
    expect(row.waitingWhy).toBe("dialog");
    expect(row.dialog?.question).toBe(QUESTION);
    expect(row.dialog?.choices).toEqual(CHOICES);
  });

  it("goes when the dialog closes", async () => {
    const { r, d } = await started(1);
    await show(r, DIALOG);
    await dialogTick(d);
    await show(r, PROMPT);
    await dialogTick(d);
    const [row] = await rows(r);
    expect(row.dialog).toBeUndefined();
    expect(row.waiting).toBeUndefined();
  });

  it("never types into the dialog", async () => {
    const { r, d } = await started(1);
    await show(r, DIALOG);
    const before = r.made[0].writes.length;
    await dialogTick(d);
    await dialogTick(d);
    expect(r.made[0].writes).toHaveLength(before);
  });
});

describe("issue 2583: one note for several agents on one dialog", () => {
  it("three agents make one note that counts them", async () => {
    const { r, d } = await started(3);
    await show(r, DIALOG);
    await dialogTick(d);
    await dialogTick(d);
    const notes = groupNotes(r);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({
      kind: "waiting",
      msg: {
        key: "bell.m.dialogMany",
        vars: { n: 3, what: QUESTION },
      },
    });
    expect(bell(r).filter((n) => !n.read)).toHaveLength(1);
  });

  it("one agent makes no group note", async () => {
    const { r, d } = await started(1);
    await show(r, DIALOG);
    await dialogTick(d);
    expect(groupNotes(r)).toHaveLength(0);
  });

  it("the note goes when the dialogs close", async () => {
    const { r, d } = await started(2);
    await show(r, DIALOG);
    await dialogTick(d);
    expect(groupNotes(r)).toHaveLength(1);
    await show(r, PROMPT);
    await dialogTick(d);
    expect(groupNotes(r).filter((n) => !n.read)).toHaveLength(0);
  });
});

async function screenOf(
  agent: string,
  o: { keep?: (ws: string) => boolean; io?: boolean } = {},
) {
  let status = 0;
  let body = "";
  const res = {
    setHeader: () => {},
    writeHead: (s: number) => (status = s),
    end: (b?: string) => (body = b ?? ""),
    set statusCode(s: number) {
      status = s;
    },
  };
  dialogScreenRoute(
    { method: "GET", url: `/api/agents/screen?agent=${agent}` } as never,
    res as never,
    "/api/agents/screen",
    o.io !== false,
    o.keep ?? null,
  );
  return { status, body: JSON.parse(body) as Record<string, any> };
}

describe("issue 2583: the dialog's screen, read without attaching", () => {
  async function onDialog() {
    const { r, d } = await started(1);
    await show(r, DIALOG);
    await dialogTick(d);
    return r;
  }

  it("is the screen's text with its question and choices", async () => {
    await onDialog();
    const { status, body } = await screenOf("be-dev");
    expect(status).toBe(200);
    expect(body.screen).toContain(QUESTION);
    expect(body.screen).not.toContain("\x1b");
    expect(body.dialog.choices).toEqual(CHOICES);
  });

  it("is refused for another project's agent, and to a caller with no terminal access", async () => {
    await onDialog();
    expect(
      (await screenOf("be-dev", { keep: (ws) => ws === "south" })).body.code,
    ).toBe("no_dialog");
    expect((await screenOf("be-dev", { io: false })).status).toBe(403);
  });

  it("is nothing for an agent with no dialog open", async () => {
    await started(1);
    const { status, body } = await screenOf("be-dev");
    expect(status).toBe(404);
    expect(body.code).toBe("no_dialog");
  });

  it("is served with the session routes the web server runs", async () => {
    let status = 200;
    const res = {
      setHeader: () => {},
      writeHead: (n: number) => (status = n),
      end: () => {},
    };
    const served = await handleSessionList(
      { method: "GET", url: "/api/agents/screen?agent=be-dev" } as never,
      res as never,
      "/api/agents/screen",
      false,
    );
    expect(served).toBe(true);
    expect(status).toBe(403);
  });
});
