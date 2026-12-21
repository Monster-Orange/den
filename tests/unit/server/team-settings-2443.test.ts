import { afterAll, describe, expect, it } from "@jest/globals";
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { enCatalog, langCatalog } from "./helpers/en-catalog.js";
import { runCommand } from "../../../src/updates/den-update.js";
import {
  pullSettings,
  settingsChange,
} from "../../../src/updates/team-settings.js";
import {
  settingsPass,
  type SettingsPassDeps,
} from "../../../src/updates/settings-pass.js";

const NAME = "@acme/engine";
const tmp: string[] = [];
const git = (cwd: string, ...a: string[]) =>
  execFileSync(
    "git",
    [
      "-c",
      "user.name=t",
      "-c",
      "user.email=1+octocat@users.noreply.github.com",
      "-c",
      "commit.gpgsign=false",
      ...a,
    ],
    { timeout: 90_000, killSignal: "SIGKILL", cwd, encoding: "utf8" },
  );

function team() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "team-set-"));
  tmp.push(base);
  const origin = path.join(base, "origin.git");
  const maint = path.join(base, "maint");
  const mine = path.join(base, "mine");
  fs.mkdirSync(maint);
  git(base, "init", "--bare", "-b", "main", origin);
  git(maint, "init", "-b", "main");
  git(maint, "remote", "add", "origin", origin);
  fs.writeFileSync(
    path.join(maint, "package.json"),
    JSON.stringify({ dependencies: { [NAME]: "1.2.0" } }),
  );
  fs.writeFileSync(path.join(maint, "acme.yml"), "a: 1\n");
  git(maint, "add", ".");
  git(maint, "commit", "-m", "start");
  git(maint, "push", "origin", "main");
  git(base, "clone", origin, mine);
  const change = (to = 2) => {
    fs.writeFileSync(path.join(maint, "acme.yml"), `a: ${to}\n`);
    git(maint, "commit", "-am", "settings");
    git(maint, "push", "origin", "main");
  };
  return { mine, change };
}

afterAll(() => {
  for (const d of tmp) fs.rmSync(d, { recursive: true, force: true });
});

describe("a config-only change to the distribution (issue 2443, item 4)", () => {
  it("is seen only when the remote has a config commit this folder lacks", async () => {
    const t = team();
    const read = () => settingsChange(t.mine, NAME, "acme.yml", runCommand);
    expect(await read()).toBeNull();
    t.change();
    expect(await read()).toMatchObject({ ref: "origin/main" });
    expect(await pullSettings(t.mine, NAME, runCommand)).toBeNull();
    expect(await read()).toBeNull();
  });

  it("a local commit of one's own is not the maintainer's change", async () => {
    const t = team();
    fs.writeFileSync(path.join(t.mine, "acme.yml"), "a: 3\n");
    git(t.mine, "commit", "-am", "mine");
    expect(
      await settingsChange(t.mine, NAME, "acme.yml", runCommand),
    ).toBeNull();
  });

  const pass = (
    mode: "notify" | "ask" | "auto" | "off",
    idle = true,
    card = true,
  ) => {
    const said: string[] = [];
    const d = {
      teamMode: () => mode,
      idle: async () => idle,
      settingsChange: async () => ({ id: "abc" }),
      askRestart: async () => card && Boolean(said.push("ask")),
      takeSettings: async () => {
        said.push("take");
        return null;
      },
      restartForSettings: async () => {
        said.push("restart");
        return { ok: true };
      },
      notice: (_v: string, _t: string, msg: { key: string }) =>
        void said.push(msg.key),
    } as unknown as SettingsPassDeps;
    return { d, said };
  };

  const said: ["notify" | "ask" | "auto" | "off", string[]][] = [
    ["off", []],
    ["notify", ["ask", "bell.m.settingsChanged"]],
    ["ask", ["ask", "bell.m.settingsChanged"]],
    ["auto", ["restart"]],
  ];
  it.each(said)("%s: said once", async (mode, want) => {
    const t = pass(mode);
    await settingsPass(t.d);
    await settingsPass(t.d);
    expect(t.said).toEqual(want);
  });

  it("after a plain restart the change is still there and is asked again", async () => {
    const t = team();
    t.change();
    const first = pass("notify");
    const again = pass("notify");
    for (const p of [first, again]) {
      p.d.settingsChange = () =>
        settingsChange(t.mine, NAME, "acme.yml", runCommand);
      await settingsPass(p.d);
      expect(p.said).toEqual(["ask", "bell.m.settingsChanged"]);
    }
  });

  it("takes only the commit that was asked about", async () => {
    const t = team();
    t.change();
    const asked = await settingsChange(t.mine, NAME, "acme.yml", runCommand);
    t.change(3);
    expect(await pullSettings(t.mine, NAME, runCommand, asked!.id)).toBeNull();
    expect(git(t.mine, "rev-parse", "HEAD").trim()).toBe(asked!.id);
  });

  it("with no restart request possible, takes the settings itself", async () => {
    const t = pass("notify", true, false);
    await settingsPass(t.d);
    expect(t.said).toEqual(["take", "bell.m.settingsChanged"]);
  });

  const blocked: ["notify" | "auto", boolean][] = [
    ["notify", false],
    ["auto", true],
  ];
  it.each(blocked)(
    "%s: a folder Den left alone is not reported as needing a restart",
    async (mode, canRestart) => {
      const t = pass(mode, true, false);
      const notices: { key: string; vars: Record<string, string> }[] = [];
      t.d.notice = (_v, _t, msg) => void notices.push(msg);
      t.d.takeSettings = async () => "blocked-why";
      if (canRestart)
        t.d.restartForSettings = async () => ({ ok: false, error: "x" });
      await settingsPass(t.d);
      expect(notices).toEqual([
        {
          key: "bell.m.settingsBlocked",
          vars: { why: "blocked-why" },
        },
      ]);
    },
  );

  it.each(["notify", "ask", "auto"] as const)(
    "%s: the restart reason and the notice text name no one",
    async (mode) => {
      const t = pass(mode);
      const said: string[] = [];
      t.d.askRestart = async (reason) => !!said.push(reason);
      t.d.restartForSettings = async (reason) => {
        said.push(reason);
        return { ok: true };
      };
      t.d.notice = (_v, text) => void said.push(text);
      await settingsPass(t.d);
      expect(said.length).toBeGreaterThan(0);
      for (const text of said) expect(text).not.toMatch(/maintainer|@/i);
    },
  );

  it("auto waits for the agent's turn to end", async () => {
    const t = pass("auto", false);
    await settingsPass(t.d);
    expect(t.said).toEqual([]);
  });
});

describe("2856: team notices name no author, also one saved before the update", () => {
  const keys = [
    "teamMoved",
    "teamMovedAsk",
    "settingsChanged",
    "settingsBlocked",
  ];
  it.each(["en", "es", "ja"])("%s", (lang) => {
    const words = lang === "en" ? enCatalog() : langCatalog(lang);
    const saved: Record<string, string> = {
      v: "1.2.7",
      why: "blocked-why",
      who: "@octocat",
    };
    for (const key of keys) {
      const text = words[`bell.m.${key}`];
      const shown = text.replace(/\{(\w+)\}/g, (m, n) => saved[n] ?? m);
      expect([key, text.includes("{who}"), /\{\w+\}/.test(shown)]).toEqual([
        key,
        false,
        false,
      ]);
    }
  });
});
