import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  conversationsFile,
  purgeRemoved,
  removeRecord,
  writeRecord,
} from "../../../src/shared/agents/records.js";
import {
  SERVER_AGENT_ID,
  SERVER_AGENT_STARTED,
  SERVER_SCOPE,
} from "../../../src/shared/agents/server-agent.js";
import { serverAgentNeverStarted } from "../../../src/shared/agents/server-agent-started.js";
import { serverAgentRow } from "../../../src/doctor/doctor-server-agent.js";

let dir = "";

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-2753-"));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const marker = () => fs.existsSync(path.join(dir, SERVER_AGENT_STARTED));
const mark = () => {
  fs.mkdirSync(path.join(dir, "server-agent"), { recursive: true });
  fs.writeFileSync(path.join(dir, SERVER_AGENT_STARTED), "1\n");
};

const past = () =>
  writeRecord(dir, {
    id: SERVER_AGENT_ID,
    workspace: SERVER_SCOPE,
    persona: "server",
    runtime: "den-claude",
    cwd: dir,
    session: { backend: "den-pty", id: "gone" },
    sessionName: "acme-den-server:server",
    startedAt: "2026-11-06T09:30:00.000Z",
    resumeToken: "0f9b0c1e-1111-2222-3333-444455556666",
  });

const removed = () => {
  past();
  removeRecord(dir, SERVER_AGENT_ID);
};

describe("issue 2753: when may Den start its own agent by itself", () => {
  it("a Den with no trace of it: yes, and nothing is written", () => {
    expect(serverAgentNeverStarted(dir)).toBe(true);
    expect(marker()).toBe(false);
  });

  it("removed, the marker kept: no", () => {
    mark();
    expect(serverAgentNeverStarted(dir)).toBe(false);
  });

  it("an upgraded Den holding only a removed record: no, and the marker is written", () => {
    removed();
    fs.rmSync(conversationsFile(dir, SERVER_AGENT_ID), { force: true });
    expect(serverAgentNeverStarted(dir)).toBe(false);
    expect(marker()).toBe(true);
  });

  it.each([
    ["a record from before the marker", past],
    ["a record removed a moment ago", removed],
    [
      "a record removed and purged, its conversations left",
      () => {
        removed();
        purgeRemoved(dir, 0, Date.now() + 1000);
      },
    ],
  ])("an upgraded Den with %s: no, and the marker is written", (_, was) => {
    was();
    expect(serverAgentNeverStarted(dir)).toBe(false);
    expect(marker()).toBe(true);
  });

  it("Doctor agrees: nothing to say once it was started and removed", () => {
    mark();
    expect(serverAgentRow(dir, false, "Acme").check).toBeNull();
  });
});
