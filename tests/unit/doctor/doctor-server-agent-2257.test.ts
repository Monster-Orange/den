import { afterAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { serverAgentRow } from "../../../src/doctor/doctor-server-agent.js";

const root = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), "den-2257-")),
);
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

let n = 0;
function stateDir(agents: string[]): string {
  const d = path.join(root, `s${n++}`, "agents");
  fs.mkdirSync(d, { recursive: true });
  for (const id of agents)
    fs.writeFileSync(
      path.join(d, `${id}.json`),
      JSON.stringify({
        id,
        workspace: id === "server" ? "den-server" : "north",
        persona: id,
      }),
    );
  return path.dirname(d);
}

describe("issue 2257: doctor names a missing server agent", () => {
  it("a Den with projects and no server agent: a warning that points at its page", () => {
    const r = serverAgentRow(stateDir(["planner"]), false, "Acme");
    expect(r.check).toEqual({
      id: "server_agent",
      status: "warn",
      detail: expect.stringContaining("/server-agent"),
    });
    expect(r.lines.join("\n")).toContain("⚠");
  });

  it("with Den's address for people, the warning gives the whole link", () => {
    const r = serverAgentRow(
      stateDir(["planner"]),
      false,
      "Acme",
      "https://den.example.test/",
    );
    expect(r.check?.detail).toContain(
      "https://den.example.test/server-agent",
    );
  });

  it("a server agent on record: no row", () => {
    expect(
      serverAgentRow(stateDir(["server", "planner"]), false, "Acme"),
    ).toEqual({
      lines: [],
      check: null,
    });
  });

  it("a fresh Den: no row (its first page offers the server agent)", () => {
    expect(serverAgentRow(stateDir([]), true, "Acme")).toEqual({
      lines: [],
      check: null,
    });
  });

  it("doctor's checks list holds the server agent row", async () => {
    const { AGENT_ROW_SOURCES } =
      await import("../../../src/doctor/doctor-command.js");
    expect(AGENT_ROW_SOURCES.map((f) => f.name)).toContain("serverAgentRows");
  });
});
