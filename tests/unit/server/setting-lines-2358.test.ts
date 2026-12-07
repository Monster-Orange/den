import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { withLines } from "../../../src/settings/ui/setting-lines.js";
import {
  noteSettingChange,
  readSettingChanges,
  writeSettingChangeFile,
} from "../../../src/shared/setting-changes.js";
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
    expect([got.readOnly, got.who, "last" in got]).toEqual([true, [WHO], false]);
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

describe("issue 2358: Den keeps each setting's last change", () => {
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

  it("an agent's allowed setting_change is recorded under Settings' key", () => {
    const d = dir();
    const file = path.join(d, "user.yml");
    writeSettingChangeFile(
      { userFile: file, backupDir: path.join(d, "settings-backups") },
      "agents:\n  max_concurrent: 3\n",
      "agents.max_concurrent",
      "builder",
    );
    expect(fs.readFileSync(file, "utf-8")).toContain("max_concurrent: 3");
    expect(readSettingChanges(d)["agents_limits.max_concurrent"]?.by).toBe(
      "builder",
    );
  });
});

describe("issue 2358: Den's server records a person's save", () => {
  let s: AgentsPageServer;

  beforeAll(async () => {
    s = await startAgentsPageServer();
  }, 60_000);

  afterAll(async () => {
    await s?.stop();
  }, 30_000);

  const changed = async () => (await s.settingsGet()).changed as Changes;

  it("stamps the saved key with who and when, only when it changed", async () => {
    expect((await changed()).cli_tabs).toBeUndefined();
    expect(await s.settings({ cli_tabs: true })).toBe(200);
    const first = (await changed()).cli_tabs;
    expect(first.by).toBe(me);
    expect(Number.isNaN(Date.parse(first.at))).toBe(false);
    expect(await s.settings({ cli_tabs: true })).toBe(200);
    expect((await changed()).cli_tabs).toEqual(first);
  }, 30_000);

  it("stamps a project's own setting, for that project only", async () => {
    const call = async (ws: string, body?: Record<string, unknown>) => {
      const url = `${s.base}/api/workspaces/settings`;
      const r = await asPerson(s.stateDir, () =>
        body
          ? fetch(url, {
              method: "POST",
              headers: {
                ...denAuth(s.stateDir),
                "content-type": "application/json",
              },
              body: JSON.stringify({ workspace: ws, ...body }),
            })
          : fetch(`${url}?workspace=${ws}`, { headers: denAuth(s.stateDir) }),
      );
      return (await r.json()) as { changed: Changes };
    };
    const saved = await call("north", { agents_max_per_project: 2 });
    expect(saved.changed.agents_max_per_project?.by).toBe(me);
    expect(
      (await call("north")).changed.agents_max_per_project,
    ).toBeDefined();
    expect((await call("south")).changed).toEqual({});
  }, 30_000);
});
