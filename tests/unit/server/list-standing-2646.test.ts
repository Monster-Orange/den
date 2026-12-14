import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import type * as http from "http";
import * as os from "os";
import * as path from "path";
import { writeRecord } from "../../../src/shared/agents/records.js";
import { setPoc } from "../../../src/shared/agents/standing.js";
import { handleSessionList } from "../../../src/sessions/session-routes.js";
import { standingOffered } from "../../../src/ui/server/public/agent-standing.js";

let dir = "";
let stateDir = "";

beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-2646-")));
  stateDir = path.join(dir, "state");
  for (const id of ["lead", "builder"])
    writeRecord(stateDir, {
      id,
      persona: id,
      runtime: "den-claude",
      workspace: "north",
      cwd: dir,
      session: { backend: "den-pty", id: `gone-${id}` },
      sessionName: `acme-north:${id}`,
      startedAt: "2026-11-01T09:59:00.000Z",
    } as Parameters<typeof writeRecord>[1]);
  setPoc(stateDir, "north", "lead");
});

afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

async function sessions(): Promise<Record<string, unknown>[]> {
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
      rotationPolicy: () => (rec) => ({ standing: rec.id === "lead" }) as never,
    },
  );
  return JSON.parse(body).sessions;
}

describe("issue 2646: the Agents page's list says who is standing", () => {
  it("carries standing, the conversation number and the point of contact", async () => {
    const rows = await sessions();
    const by = (id: string) => rows.find((r) => r.agent === id)!;
    expect([by("lead").standing, by("lead").sessionNo, by("lead").poc]).toEqual(
      [true, 1, true],
    );
    expect(
      ["standing", "sessionNo", "poc"].filter((k) => k in by("builder")),
    ).toEqual([]);
    expect(standingOffered(rows)).toBe(true);
  });
});
