import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { GateStore } from "../../../src/gate/store.js";
import { withLines } from "../../../src/settings/ui/setting-lines.js";
import { storedAt } from "../../../src/settings/ui/setting-paths.js";
import {
  changedPaths,
  noteSettingChange,
  readSettingChanges,
  writeUserFile,
} from "../../../src/shared/setting-changes.js";
import { settingChangeKeys } from "../../../src/ui/cli/setting-change.js";
import { asPerson } from "./helpers/as-person.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { denAuth } from "./helpers/den-auth.js";

type Changes = Record<string, { at: string; by: string }>;

const me = os.userInfo().username;
const WHO = "set.ui.whoSignedIn";
const t = (k: string) => k;
const A = { at: "2026-11-01T10:00:00.000Z", by: "a" };
const B = { at: "2026-11-02T10:00:00.000Z", by: "b" };

describe("issue 2358: the data each Settings row gets", () => {
  const row = { id: "x.y", keys: ["x.y", "x.z"], write: () => true };
  const kit = { kind: "toggle", id: "x.y", label: "X" };
  const line = (
    changed: Changes,
    more: Record<string, unknown> = {},
    o: { readOnly?: boolean; decl?: object; kit?: object } = {},
  ) =>
    withLines(
      { ...kit, ...more },
      o.decl ?? row,
      { data: { changed }, workspace: "north", wsSettings: null },
      { t, readOnly: o.readOnly ?? false },
    ) as unknown as Record<string, unknown>;

  it("can change: the newest change among the row's keys", () => {
    const got = line({ "x.y": A, "x.z": B });
    expect(got.last).toEqual(B);
    expect(got.who).toEqual([WHO]);
    expect(got.readOnly).toBeUndefined();
  });

  it("a key under a row's key counts; a look-alike doesn't", () => {
    expect(line({ "x.y.python": A, "x.yy": B }).last).toEqual(A);
  });

  it("never changed: null", () => {
    expect(line({}).last).toBeNull();
  });

  it("can't change: the row is read-only and names who can", () => {
    const got = line({ "x.y": A }, {}, { readOnly: true });
    expect(got.readOnly).toBe(true);
    expect(got.who).toEqual([WHO]);
    expect(got.last).toEqual(A);
    expect(line({}, {}, { readOnly: true }).last).toBeNull();
  });

  it("no data: a row that saves nothing, and a distribution's, get none", () => {
    for (const decl of [
      { id: "about" },
      { id: "d", keys: ["x.y"], scope: "distribution" },
    ]) {
      const got = line({ "x.y": A }, {}, { decl });
      expect(["who" in got, "last" in got]).toEqual([false, false]);
    }
  });

  it("can't change, with no record: read-only, who can, no history", () => {
    const decl = { id: "own.route", write: () => true };
    const got = line({}, {}, { readOnly: true, decl });
    expect([got.readOnly, got.who, "last" in got]).toEqual([
      true,
      [WHO],
      false,
    ]);
  });

  it("a row that only shows or lists gets none", () => {
    for (const kind of ["note", "list", "action"])
      expect("last" in line({ "x.y": A }, { kind })).toBe(false);
  });

  it("several rows from one setting: one line, on the last that sets it", () => {
    const got = withLines(
      [kit, { ...kit, id: "x.z" }, { kind: "note", id: "n" }],
      row,
      { data: { changed: { "x.y": A } } },
      { t, readOnly: false },
    ) as unknown as Record<string, unknown>[];
    expect(got.map((r) => "last" in r)).toEqual([false, true, false]);
  });

  it("a project's row reads that project's own record", () => {
    const decl = {
      id: "workspace.editor",
      scope: "workspace",
      write: () => true,
    };
    const got = withLines(
      { ...kit, kind: "picker" },
      decl,
      { data: { changed: {} }, wsSettings: { changed: { editor: B } } },
      { t, readOnly: false },
    ) as unknown as Record<string, unknown>;
    expect(got.last).toEqual(B);
  });
});

const ENGINE = path.join(__dirname, "../../..");

describe("issue 2358: every writer of a settings file records", () => {
  const made: string[] = [];
  const dir = () => {
    made.push(fs.mkdtempSync(path.join(os.tmpdir(), "den-2358-")));
    return made[made.length - 1];
  };

  afterAll(() => {
    for (const d of made) fs.rmSync(d, { recursive: true, force: true });
  });

  it("keeps the latest per key", () => {
    const d = dir();
    expect(readSettingChanges(d)).toEqual({});
    noteSettingChange(d, ["a.b", "c"], "x", A.at);
    noteSettingChange(d, ["a.b"], "y", B.at);
    expect(readSettingChanges(d)).toEqual({
      "a.b": { at: B.at, by: "y" },
      c: { at: A.at, by: "x" },
    });
  });

  it("a first change on a fresh install keeps Den's state folder private", () => {
    const state = path.join(dir(), "fresh", ".den");
    writeUserFile(path.join(dir(), "user.yml"), "cli_tabs: true\n", {
      stateDir: state,
    });
    expect(fs.statSync(state).mode & 0o777).toBe(0o700);
  });

  it("a second write of its own is still compared with the file", () => {
    const d = dir();
    const file = path.join(d, "user.yml");
    writeUserFile(file, "a: 1\n", { stateDir: d, by: "x" });
    writeUserFile(file, "a: 1\nb: 2\n", {
      stateDir: d,
      by: "y",
      value: { a: 1, b: 2 },
    });
    fs.writeFileSync(file, "a: 9\nb: 2\n");
    writeUserFile(file, "a: 9\nb: 3\n", { stateDir: d, by: "z" });
    const got = readSettingChanges(d);
    expect([got.a?.by, got.b?.by]).toEqual(["x", "z"]);
  });

  it("names the paths that changed, set or removed, and no others", () => {
    expect(
      changedPaths(
        { a: { b: 1, c: [1] }, d: 2 },
        { a: { b: 1, c: [2] }, e: 3 },
      ).sort(),
    ).toEqual(["a.c", "d", "e"]);
  });

  it("the user config's writer: the changed paths, under who wrote", () => {
    const d = dir();
    const file = path.join(d, "user.yml");
    writeUserFile(file, "agents:\n  max_concurrent: 3\n", {
      by: "builder",
      stateDir: d,
    });
    writeUserFile(file, "agents:\n  max_concurrent: 3\ncli_tabs: true\n", {
      by: "planner",
      stateDir: d,
    });
    const got = readSettingChanges(d);
    expect(got["agents.max_concurrent"]?.by).toBe("builder");
    expect(got.cli_tabs?.by).toBe("planner");
  });

  it("the gate's three writers: settings, boxes, runner entries", () => {
    const d = dir();
    const gate = new GateStore({ dir: d });
    gate.writeSettings({ cpu_slots: 3 }, "builder");
    gate.setBox({ name: "box-a", ssh: "ci@box-a.example" });
    gate.setRunnerEntry({
      repo: "acme/app",
      box: "box-a",
      labels: ["x"],
      routing_variable: "RUNS_ON",
      owner: "ci",
    });
    const got = readSettingChanges(d);
    expect(got["gate_slots.cpu_slots"]?.by).toBe("builder");
    expect(got["gate_slots.boxes"]).toBeDefined();
    expect(got["gate_slots.runner_entries"]).toBeDefined();
  });
});

describe("issue 2358: each row reads the path its setting is written to", () => {
  const rows = JSON.parse(
    fs.readFileSync(
      path.join(__dirname, "../../fixtures/settings-row-keys.json"),
      "utf-8",
    ),
  ) as Record<string, { scope: string; keys: string[] }>;
  const paths = Object.entries(rows).flatMap(
    ([id, r]) => storedAt({ id, ...r }, "north")?.paths ?? [],
  );
  const NO_ROW = [
    "agents.*.grants",
    "agents.*.sandbox",
    "agents.*.skill_packs",
    "agents.exited_shell_minutes",
    "agents.github.email",
    "agents.github.name",
    "agents.github.signing_key",
    "agents.github_agents.*.email",
    "agents.github_agents.*.name",
    "agents.github_agents.*.signing_key",
    "agents.github_agents.*.token",
    "agents.keep_running_after_logout",
    "agents.lock_wait_minutes",
    "agents.restart_wait_minutes",
    "agents.rotation_wait_minutes",
    "agents.runtime_catalog",
    "agents.runtime_catalog.**",
    "agents.sandbox",
    "agents.sandbox_sockets",
    "agents.token_peer_wait_ms",
    "agents.turn_read_max_mb",
    "agents.unasked_exit_window_minutes",
    "approvals",
    "approvals.**",
    "embed",
    "mcp.actions",
    "panes.connect_timeout_seconds",
    "panes.reconnect_seconds",
    "secrets.**",
    "web.allow_plain_http_remote",
    "web.edge_unattested",
    "agents.coach.release_repos",
    "agents.coach.release_lead",
  ];

  it("every setting_change key lands on a row, or is one with no row", () => {
    const miss = settingChangeKeys().filter(
      (k) =>
        !NO_ROW.includes(k) &&
        !paths.some((p) => k === p || k.startsWith(`${p}.`)),
    );
    expect(miss).toEqual([]);
  });
});

describe("issue 2358: Den's server and CLI record each save", () => {
  let s: AgentsPageServer;

  beforeAll(async () => {
    s = await startAgentsPageServer();
  }, 60_000);

  afterAll(async () => {
    await s?.stop();
  }, 30_000);

  const changed = async () => (await s.settingsGet()).changed as Changes;
  const call = async (url: string, body?: Record<string, unknown>) => {
    const r = await asPerson(s.stateDir, () =>
      fetch(`${s.base}${url}`, {
        method: body ? "POST" : "GET",
        headers: {
          ...denAuth(s.stateDir),
          "content-type": "application/json",
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
    );
    return (await r.json()) as { changed: Changes };
  };

  it("stamps the saved key with who and when, only when it changed", async () => {
    expect((await changed()).cli_tabs).toBeUndefined();
    expect(await s.settings({ cli_tabs: true })).toBe(200);
    const first = (await changed()).cli_tabs;
    expect(first.by).toBe(me);
    expect(Number.isNaN(Date.parse(first.at))).toBe(false);
    expect(await s.settings({ cli_tabs: true })).toBe(200);
    expect((await changed()).cli_tabs).toEqual(first);
  }, 30_000);

  it.each([
    [{ crash_loop: { restarts: 7 } }, "web.crash_loop_restarts"],
    [{ agents_limits: { max_concurrent: 4 } }, "agents.max_concurrent"],
    [{ gate_slots: { cpu_slots: 3 } }, "gate_slots.cpu_slots"],
  ])(
    "a Settings save of %j records %s",
    async (body, key) => {
      expect(await s.settings(body)).toBe(200);
      expect((await changed())[key]).toBeDefined();
    },
    30_000,
  );

  it("a row with its own route records too", async () => {
    const bin = path.join(s.tmp, "codex");
    fs.writeFileSync(bin, "#!/bin/sh\necho codex-cli 0.1.0\n", { mode: 0o755 });
    const saved = await call("/api/agents/runtimes/codex/path", {
      scope: "global",
      bin,
    });
    expect((saved as unknown as { error?: string }).error).toBeUndefined();
    expect((await changed())["agents.runtimes.codex.bin"]).toBeDefined();
  }, 30_000);

  it("`den config` records too", async () => {
    execFileSync(
      path.join(ENGINE, "bin", "den"),
      ["config", "agents.max_per_project=5"],
      {
        cwd: path.join(s.tmp, "dist"),
        env: {
          PATH: process.env.PATH,
          HOME: path.join(s.tmp, "home"),
          DEN_ROOT: path.join(s.tmp, "dist"),
          DEN_ENGINE_ROOT: ENGINE,
          ACME_HOME: s.stateDir,
        },
      },
    );
    expect((await changed())["agents.max_per_project"]?.by).toBe(me);
  }, 60_000);

  it("stamps a project's own setting, for that project only", async () => {
    const url = "/api/workspaces/settings";
    const saved = await call(url, {
      workspace: "north",
      agents_max_per_project: 2,
    });
    expect(saved.changed["agents.max_per_project"]?.by).toBe(me);
    expect(
      (await call(`${url}?workspace=north`)).changed["agents.max_per_project"],
    ).toBeDefined();
    expect((await call(`${url}?workspace=south`)).changed).toEqual({});
  }, 30_000);
});
