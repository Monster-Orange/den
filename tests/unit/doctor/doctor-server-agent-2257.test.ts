import { afterAll, describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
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
    expect(r.check?.detail).toContain("https://den.example.test/server-agent");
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
});

describe("issue 2257: the doctor command prints the server agent row", () => {
  const engine = path.resolve(__dirname, "../../..");

  function doctor(args: string[]): string {
    const dist = path.join(root, "dist");
    const home = path.join(root, "home");
    const write = (file: string, text: string) => {
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      fs.writeFileSync(file, text);
    };
    write(path.join(dist, "den.yml"), "product:\n  name: den\n");
    write(path.join(dist, "config", "den.yml"), "environments: [local]\n");
    write(
      path.join(dist, "config", "local", "workspaces.yml"),
      "active: default\nworkspaces:\n  default:\n    services:\n      shop:\n        mode: dev-managed\n",
    );
    fs.mkdirSync(path.join(home, ".den"), { recursive: true, mode: 0o700 });
    const r = spawnSync(
      path.join(engine, "node_modules", ".bin", "tsx"),
      [path.join(engine, "src", "ui", "cli", "index.ts"), "doctor", ...args],
      {
        cwd: dist,
        encoding: "utf-8",
        timeout: 90_000,
        env: {
          ...process.env,
          DEN_ROOT: dist,
          DEN_ENGINE_ROOT: engine,
          DEN_HOME: path.join(home, ".den"),
          DEN_EDGE_DIR: path.join(home, "edge-state"),
          HOME: home,
          NO_COLOR: "1",
          CI: "1",
        },
      },
    );
    return r.stdout ?? "";
  }

  it("in its report", () => {
    const { checks } = JSON.parse(doctor(["--json"])) as {
      checks: { id: string; status: string }[];
    };
    expect(checks.find((c) => c.id === "server_agent")?.status).toBe("warn");
  }, 120_000);

  it("in its text", () => {
    expect(doctor([])).toContain("/server-agent");
  }, 120_000);
});
