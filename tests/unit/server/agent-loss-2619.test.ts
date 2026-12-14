import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import type * as http from "http";
import * as os from "os";
import * as path from "path";
import { writeRecord } from "../../../src/shared/agents/records.js";
import { ROTATE_DEFAULTS } from "../../../src/shared/agents/rotate-settings.js";
import { handleSessionList } from "../../../src/sessions/session-routes.js";
import { savedWork } from "../../../src/agents/saved-work.js";
import { NOTIFICATIONS_FILE } from "../../../src/notifications/notifications.js";
import {
  endedChip,
  lossList,
} from "../../../src/ui/server/public/agent-loss.js";

let dir = "";
let stateDir = "";
const at = "2026-11-01T10:00:00.000Z";

beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-2619-")));
  stateDir = path.join(dir, "state");
  const rec = (id: string, extra: object) =>
    writeRecord(stateDir, {
      id,
      persona: "builder",
      runtime: "den-claude",
      workspace: "north",
      cwd: dir,
      session: { backend: "den-pty", id: `gone-${id}` },
      sessionName: `acme-north:${id}`,
      startedAt: "2026-11-01T09:59:00.000Z",
      stoppedAt: at,
      ...extra,
    } as Parameters<typeof writeRecord>[1]);
  rec("byden", {
    endedBy: { stoppedAt: at, why: "pr_done", prs: ["https://x/pull/1"] },
  });
  rec("byperson", {});
  rec("resumed", {
    endedBy: {
      stoppedAt: "2026-11-01T09:59:30.000Z",
      why: "pr_done",
      prs: ["https://x/pull/2"],
    },
  });
  const files = path.join(stateDir, "agent-files", "byperson");
  fs.mkdirSync(files, { recursive: true });
  fs.writeFileSync(
    path.join(files, "handoff.md"),
    "## Open items\nfix it\n## Next step\nfix it\n",
  );
});

afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

async function rows(): Promise<Record<string, any>> {
  let body = "";
  const res = {
    statusCode: 200,
    setHeader() {},
    writeHead() {},
    end(b?: string) {
      body = b ?? "";
    },
  } as unknown as http.ServerResponse;
  await handleSessionList(
    { method: "GET", url: "/api/sessions" } as http.IncomingMessage,
    res,
    "/api/sessions",
    true,
    {
      stateDir: () => stateDir,
      dist: () => "acme",
      activeWorkspaces: () => ["north"],
      connectExisting: async () => null,
    },
  );
  return Object.fromEntries(
    JSON.parse(body).sessions.map((r: any) => [r.agent, r]),
  );
}

describe("issue 2619: a merged pull request and saved work", () => {
  it("a merged pull request ends nobody unless a person chose it", () => {
    expect(ROTATE_DEFAULTS.on_pr_merged).toBe(false);
  });

  it("an agent Den ended looks different from one a person stopped", async () => {
    const r = await rows();
    expect([r.byden.ended?.why, r.byperson.ended]).toEqual([
      "pr_done",
      undefined,
    ]);
    expect([endedChip(r.byden), endedChip(r.byperson)]).toEqual([
      "ag.chip.ended",
      null,
    ]);
  });

  it("removing one with saved work names what would be lost", async () => {
    const r = await rows();
    expect(r.byperson.loses).toEqual(["handoff"]);
    expect(r.byden.loses).toBeUndefined();
    expect(lossList([r.byden, r.byperson])).toEqual([
      { agent: "byperson", loses: ["handoff"] },
    ]);
  });

  it("an agent Den ended, then a person stopped, is not shown as ended", async () => {
    const r = await rows();
    expect([r.resumed.ended, endedChip(r.resumed)]).toEqual([undefined, null]);
  });

  const saved = (file: string, body: object) => {
    const to = path.join(stateDir, file);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, JSON.stringify(body));
    return ["open", "closed"].map((id) =>
      savedWork(stateDir, { id } as Parameters<typeof savedWork>[1]),
    );
  };

  it("an answered question no longer keeps the worker", () => {
    const asked = (id: string, extra: object) => ({
      subject: `agent:${id}`,
      msg: { key: "bell.m.asked" },
      ...extra,
    });
    expect(
      saved(NOTIFICATIONS_FILE, {
        items: [asked("open", {}), asked("closed", { settled: at })],
      }),
    ).toEqual([["question"], []]);
  });

  it("a finished pull request watch no longer keeps the worker", () => {
    expect(
      saved(path.join("github", "watches.json"), {
        watches: [
          { agent: "open", phase: "running" },
          { agent: "closed", phase: "done" },
        ],
      }),
    ).toEqual([["watch"], []]);
  });
});
