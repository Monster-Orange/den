import { afterEach, describe, expect, it } from "@jest/globals";
import { createHash } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { hubSkillsFor } from "../../../src/agents/hub-skill-delivery.js";
import { syncHubSkills } from "../../../src/hub-link/hub-skills.js";
import { listedSessions } from "../../../src/sessions/session-routes.js";
import { writeRecord } from "../../../src/shared/agents/records.js";
import {
  hubSkillsKey,
  readHubSkills,
  writeHubSkills,
} from "../../../src/shared/agents/hub-skills-store.js";

const HUB = { url: "https://hub.example.test", token: "t", company: "acme" };
const BODY = "BODY-TEXT";
const SHA = createHash("sha256").update(BODY).digest("hex");

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) {
    const open = (dir: string) => {
      fs.chmodSync(dir, 0o700);
      for (const e of fs.readdirSync(dir, { withFileTypes: true }))
        if (e.isDirectory()) open(path.join(dir, e.name));
    };
    open(d);
    fs.rmSync(d, { recursive: true, force: true });
  }
});
const state = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-3394-"));
  dirs.push(d);
  return d;
};

const row = (pack: string, packId?: string) => ({
  skill: `${pack}:tidy`,
  ...(packId ? { packId } : {}),
  version: 1,
  from: [{ kind: "company" }],
  files: [{ path: "SKILL.md", sha256: SHA, bytes: BODY.length }],
});

async function sync(dir: string, ...rows: ReturnType<typeof row>[]) {
  const etag = `"${createHash("sha256").update(JSON.stringify(rows)).digest("hex")}"`;
  const f = (async (url: string, init?: RequestInit) => {
    if (!String(url).endsWith("/api/skills")) return new Response(BODY);
    const had = new Headers(init?.headers).get("if-none-match");
    if (had === etag) return new Response(null, { status: 304 });
    return new Response(JSON.stringify({ skills: rows }), {
      headers: { etag },
    });
  }) as unknown as typeof fetch;
  expect(await syncHubSkills(dir, HUB, { fetch: f })).toMatchObject({
    state: "ok",
  });
}

const atLaunch = (dir: string, off: string[]) =>
  hubSkillsFor({
    stateDir: dir,
    on: true,
    key: hubSkillsKey(HUB.url, HUB.company),
    workspace: "north",
    persona: { id: "builder", origin: "local" },
    ownPlugins: [],
    off,
  }).skills.map((s) => s.id);

function inTheList(dir: string, off: string[]): string[] {
  writeRecord(dir, {
    id: "scout",
    persona: "builder",
    runtime: "den-claude",
    workspace: "north",
    cwd: dir,
    session: { backend: "den-pty", id: "gone" },
    sessionName: "acme-north:scout",
    startedAt: "2026-11-06T09:30:00.000Z",
    skillsOff: off,
  });
  const rows = listedSessions([], {
    stateDir: () => dir,
    dist: () => "acme",
    activeWorkspaces: () => ["north"],
  });
  return rows.find((r) => r.agent === "scout")?.skillsOff ?? [];
}

describe("issue 3394: a skill turned off stays off when its pack is renamed", () => {
  it("at the next launch and in the agent's skill list, rename after rename", async () => {
    const dir = state();
    const off = ["first:tidy"];
    await sync(dir, row("first", "p1"));
    expect(atLaunch(dir, off)).toEqual([]);
    for (const name of ["second", "third"]) {
      await sync(dir, row(name, "p1"));
      expect(atLaunch(dir, off)).toEqual([]);
      expect(inTheList(dir, off)).toEqual([`${name}:tidy`]);
    }
  });

  it("a list saved before the update survives the first rename", async () => {
    const dir = state();
    await sync(dir, row("first", "p1"));
    const kept = readHubSkills(dir);
    fs.rmSync(path.join(dir, "hub-skills", "packs.json"), { force: true });
    writeHubSkills(dir, {
      onlyPersonas: [],
      etag: kept.etag,
      skills: kept.skills.map(({ packId: _id, ...s }) => s),
    });
    fs.rmSync(path.join(dir, "hub-skills", "packs.json"), { force: true });
    await sync(dir, row("first", "p1"));
    await sync(dir, row("second", "p1"));
    expect(atLaunch(dir, ["first:tidy"])).toEqual([]);
  });

  it("turning it on again after the rename works", async () => {
    const dir = state();
    await sync(dir, row("first", "p1"));
    await sync(dir, row("second", "p1"));
    const shown = inTheList(dir, ["first:tidy"]);
    const saved = shown.filter((id) => id !== "second:tidy");
    expect(inTheList(dir, saved)).toEqual([]);
    expect(atLaunch(dir, saved)).toEqual(["second:tidy"]);
  });

  it("with no pack id from Hub, the same skill name stays off", async () => {
    const dir = state();
    await sync(dir, row("first"));
    await sync(dir, row("second"));
    expect(atLaunch(dir, ["first:tidy"])).toEqual([]);
    expect(inTheList(dir, ["first:tidy"])).toEqual(["second:tidy"]);
  });

  it("a known pack that goes away does not turn off another pack's skill", async () => {
    const dir = state();
    await sync(dir, row("first", "p1"), row("other", "p2"));
    await sync(dir, row("other", "p2"));
    expect(atLaunch(dir, ["first:tidy"])).toEqual(["other:tidy"]);
  });
});
