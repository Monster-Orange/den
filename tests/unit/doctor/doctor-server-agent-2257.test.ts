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

  it("doctor's checks list and its text both carry the row", () => {
    const src = fs.readFileSync(
      path.resolve("src/doctor/doctor-command.ts"),
      "utf8",
    );
    const body = (name: string) =>
      src.slice(src.indexOf(`async function ${name}(`)).split("\n}\n")[0];
    expect(body("agentRowChecks")).toContain("await serverAgentRows()");
    expect(body("watchAndAgentLines")).toContain("await serverAgentRows()");
    expect(src).toContain("for (const c of await agentRowChecks())");
    expect(src).toContain("of await watchAndAgentLines()");
  });
});
