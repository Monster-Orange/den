import { afterAll, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { recordedPersonaFields } from "../../../src/agents/persona-pin.js";
import { refreshHubPersonas } from "../../../src/hub-link/hub-persona-pane.js";
import { NotificationStore } from "../../../src/notifications/notifications.js";
import { loadHubPersonas } from "../../../src/shared/agents/hub-personas.js";
import {
  writeRecord,
  type AgentRecord,
} from "../../../src/shared/agents/records.js";

jest.mock("../../../src/hub-link/hub.js", () => ({
  ...jest.requireActual<object>("../../../src/hub-link/hub.js"),
  readHubConfig: () => ({ url: "https://hub.example.test" }),
  readHubToken: async () => "t",
}));

const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "den-2364-join-"));
const was = process.env.DEN_HOME;
process.env.DEN_HOME = stateDir;
const realFetch = globalThis.fetch;

let approved = true;
const puts: unknown[] = [];
const row = {
  id: "p1",
  slug: "reviewer",
  version: 2,
  name: "reviewer",
  summary: "reviewer",
};
globalThis.fetch = (async (input: string | URL, init: RequestInit) => {
  const u = new URL(String(input));
  if (init.method === "PUT") {
    puts.push(JSON.parse(String(init.body)).personas);
    return new Response("{}");
  }
  if (u.pathname === "/api/personas")
    return Response.json({ personas: approved ? [row] : [], retired: [] });
  return Response.json({ ...row, body: "reviewer v2" });
}) as unknown as typeof fetch;

afterAll(() => {
  globalThis.fetch = realFetch;
  if (was === undefined) delete process.env.DEN_HOME;
  else process.env.DEN_HOME = was;
  fs.rmSync(stateDir, { recursive: true, force: true });
});

describe("2364: the delivery timer's persona refresh", () => {
  it("reports the personas in use and notes one that lost its approval", async () => {
    await refreshHubPersonas();
    const p = loadHubPersonas(stateDir).find((x) => x.id === "hub.reviewer")!;
    writeRecord(stateDir, {
      id: "ag-1",
      ...recordedPersonaFields(p),
      runtime: "claude",
      workspace: "north",
      cwd: stateDir,
      session: { kind: "tmux", name: "ag-1" },
      sessionName: "ag-1",
      startedAt: "2026-12-13T00:00:00.000Z",
    } as unknown as AgentRecord);
    approved = false;
    await refreshHubPersonas();
    expect(puts.at(-1)).toEqual([
      { slug: "reviewer", version: 2, agents: 1 },
    ]);
    const notes = JSON.stringify(new NotificationStore(stateDir).list());
    expect(notes).toContain("bell.m.personaUnapproved");
  });
});
