import { afterEach, describe, expect, it } from "@jest/globals";
import * as http from "http";
import type { AddressInfo } from "net";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  resolveAgentsDeps,
  typeIntoAgent,
} from "../../../src/agents/agent-ops.js";
import { unsent } from "../../../src/agents/typed-box-cli.js";
import {
  clearDraft,
  draftPending,
} from "../../../src/shared/agents/draft-input.js";
import { readRecord } from "../../../src/shared/agents/records.js";
import { handleSessionUpgrade } from "../../../src/sessions/session-routes.js";
import "../../../src/shared/agents/runtimes.js";
import { cleanupRigs, rig, settle } from "../agents/helpers/rig.js";
import { wsConnect, type TestWs } from "./helpers/ws-client.js";

let sid = "";
let server: http.Server | undefined;
let ws: TestWs | undefined;
afterEach(async () => {
  ws?.destroy();
  ws = undefined;
  server?.closeAllConnections();
  server?.close();
  server = undefined;
  clearDraft(sid);
  unsent.clear();
  await cleanupRigs();
});
const NOTICE = `Den: GitHub watch gw-1111 finished: acme/app pull request 7 (head abc1234): 3 passed, 0 failed, 0 skipped.`;
const WORDS = "half typed, not sent";

describe("words typed through the web page (issue 2849)", () => {
  it("the notice waits while the words are in the box; after they are deleted it arrives once", async () => {
    const r = await rig();
    expect(
      await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps),
    ).toBe(0);
    await settle();
    const d = resolveAgentsDeps(r.deps);
    sid = readRecord(r.stateDir, "planner")!.session.id;
    const pty = r.made[0];
    const s = { box: "" };
    const unread: string[] = [];
    const submitted: string[] = [];
    const draw = () =>
      pty.emit(
        `\x1b[2J\x1b[H⏺ idle\r\n${"─".repeat(40)}\r\n❯ ${s.box}\r\n${"─".repeat(40)}`,
      );
    const read = () => {
      for (const k of unread.splice(0)) {
        if (k === "\x15") s.box = "";
        else if (k === "\x7f") s.box = Array.from(s.box).slice(0, -1).join("");
        else if (k === "\r") {
          if (s.box) submitted.push(s.box);
          s.box = "";
        } else s.box += k.replace("\x1b[200~", "").replace("\x1b[201~", "");
      }
      draw();
    };
    pty.write = (b: Buffer) => {
      unread.push(b.toString());
    };
    draw();
    await settle();
    const spin = setInterval(read, 120);

    server = http.createServer((_q, res) => res.end());
    server.on("upgrade", (req, socket, head) => {
      void handleSessionUpgrade(
        req,
        socket,
        head,
        new URL(req.url ?? "/", "http://localhost").pathname,
        "req-1",
        {
          stateDir: () => r.stateDir,
          dist: () => "acme",
          connectExisting: async () => r.deps.connect!(),
          activeWorkspaces: () => ["north"],
          workspaceExists: (w) => w === "north",
          pty: () => r.pty,
          typed: () => undefined,
          draftWaiting: () => 0,
        },
      );
    });
    await new Promise<void>((res) => server!.listen(0, "localhost", res));
    const port = (server.address() as AddressInfo).port;
    const c = await wsConnect(port, `/api/sessions/${sid}/io`, {
      "sec-websocket-protocol": "den.io",
    });
    if (!c.ok) throw new Error(`refused ${c.status}`);
    ws = c.ws;
    await settle(300);

    ws.sendBinary(Buffer.from(WORDS));
    await settle(400);
    const afterTyping = { box: s.box, noted: draftPending(sid) };

    const refused = await typeIntoAgent(d, "planner", NOTICE, {
      onDraft: "refuse",
    });
    const afterNotice = { box: s.box, submitted: [...submitted] };

    ws.sendBinary(Buffer.from("\x15"));
    await settle(400);
    const afterDelete = s.box;
    for (let i = 0; i < 3 && !submitted.length; i++)
      await typeIntoAgent(d, "planner", NOTICE, { onDraft: "refuse" });
    await settle(300);
    clearInterval(spin);

    expect(afterTyping).toEqual({ box: WORDS, noted: true });
    expect(refused).toBe(false);
    expect(afterNotice).toEqual({ box: WORDS, submitted: [] });
    expect(afterDelete).toBe("");
    expect(submitted).toEqual([NOTICE]);
  }, 120_000);
});
