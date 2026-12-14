import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import type * as http from "http";
import * as os from "os";
import * as path from "path";
import { writeRecord } from "../../../src/shared/agents/records.js";
import { handleSessionList } from "../../../src/sessions/session-routes.js";

let dir = "";
let stateDir = "";
const problem = { code: "unreadable", reason: "token source file: /x" };

beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-2568-")));
  stateDir = path.join(dir, "state");
  for (const id of ["scout", "builder"])
    writeRecord(stateDir, {
      id,
      persona: id,
      runtime: "den-claude",
      workspace: "north",
      cwd: dir,
      session: { backend: "den-pty", id: `gone-${id}` },
      sessionName: `acme-north:${id}`,
      startedAt: "2026-11-01T09:59:00.000Z",
      ...(id === "scout" ? { githubToken: problem } : {}),
    } as Parameters<typeof writeRecord>[1]);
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
    },
  );
  return JSON.parse(body).sessions;
}

describe("issue 2568: the Agents page's list says why a token can't be read", () => {
  it("carries the code and reason for that agent only", async () => {
    const rows = await sessions();
    const by = (id: string) => rows.find((r) => r.agent === id)!;
    expect(by("scout").githubToken).toEqual(problem);
    expect("githubToken" in by("builder")).toBe(false);
  });
});
