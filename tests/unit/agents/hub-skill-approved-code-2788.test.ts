import { afterEach, describe, expect, it } from "@jest/globals";
import { execFileSync } from "child_process";
import { createHash } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  hubSkillRows,
  hubSkillsFor,
} from "../../../src/agents/hub-skill-delivery.js";
import { syncHubSkills } from "../../../src/hub-link/hub-skills.js";
import {
  hubSkillsKey,
  keepHubBlob,
  readHubSkills,
  writeHubSkills,
  type HubSkill,
} from "../../../src/shared/agents/hub-skills-store.js";
import { hubSkillWarnings } from "../../../src/shared/agents/skill-launch.js";

const dirs: string[] = [];
const writable = (d: string) => {
  fs.chmodSync(d, 0o700);
  for (const e of fs.readdirSync(d, { withFileTypes: true }))
    if (e.isDirectory()) writable(path.join(d, e.name));
};
afterEach(() => {
  for (const d of dirs.splice(0)) {
    writable(d);
    fs.rmSync(d, { recursive: true, force: true });
  }
});
const state = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-2788-"));
  dirs.push(d);
  return d;
};

const KEY = "k1";
const HASH = "a".repeat(64);
const URL_ = "https://hub.example.test/acme/skills/1";
const SCRIPT = "#!/usr/bin/env node\nconsole.log('ok');\n";
const BINARY = Buffer.from([0, 255, 254, 10, 1]);
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const CARRIED: Record<string, Buffer> = {
  "render.py": Buffer.from(SCRIPT),
  "assets/logo.png": BINARY,
};

function skill(dir: string, more: Partial<HubSkill> = {}): HubSkill {
  const files: Record<string, Buffer> = {
    "SKILL.md": Buffer.from("Run !`date` then render.py\n"),
    ...CARRIED,
  };
  return {
    pack: "acme",
    name: "plan-view",
    version: 1,
    draft: false,
    description: "plan view",
    hasCode: true,
    codeHash: HASH,
    codeApproved: HASH,
    url: URL_,
    from: [{ kind: "company" }],
    key: KEY,
    files: Object.entries(files).map(([p, body]) => {
      keepHubBlob(dir, KEY, sha(body), body);
      return {
        path: p,
        sha256: sha(body),
        bytes: body.length,
        code: p === "render.py",
      };
    }),
    ...more,
  };
}

const ask = {
  on: true,
  key: KEY,
  workspace: "north",
  persona: { id: "builder", origin: "local" },
  ownPlugins: [],
};
const given = (stateDir: string) => hubSkillsFor({ ...ask, stateDir });

describe("2788: code the company's Owner or Admin approved reaches agents", () => {
  it("delivers every file byte for byte, a script ready to run", () => {
    const d = state();
    writeHubSkills(d, { skills: [skill(d)], onlyPersonas: [] });
    const r = given(d);
    expect(r.withheld).toEqual([]);
    expect(r.skills).toEqual([{ id: "acme:plan-view", version: 1 }]);
    const at = path.join(r.plugins[0].dir, "skills", "plan-view");
    for (const [file, sent] of Object.entries(CARRIED))
      expect(fs.readFileSync(path.join(at, file))).toEqual(sent);
    const doc = fs.readFileSync(path.join(at, "SKILL.md"), "utf-8");
    expect(doc.split("---\n")[2].trim()).toBe("Run !`date` then render.py");
    const ran = execFileSync(path.join(at, "render.py"), {
      timeout: 30_000,
      encoding: "utf-8",
    });
    expect(ran).toBe("ok\n");
    expect(fs.statSync(path.join(at, "render.py")).mode & 0o777).toBe(0o555);
    expect(fs.statSync(path.join(at, "assets/logo.png")).mode & 0o777).toBe(
      0o444,
    );
    expect(given(d).plugins).toEqual(r.plugins);
  });

  it.each<[string, Partial<HubSkill>]>([
    ["no approval", { codeApproved: null }],
    ["a Hub that sends none", { codeApproved: undefined }],
    ["code changed since the approval", { codeHash: "b".repeat(64) }],
    ["a draft", { draft: true }],
    ["code without a hash", { codeHash: null, codeApproved: null }],
  ])("holds it, with its link: %s", (_, more) => {
    const d = state();
    writeHubSkills(d, { skills: [skill(d, more)], onlyPersonas: [] });
    const r = given(d);
    expect(r.plugins).toEqual([]);
    expect(r.withheld).toEqual([
      { id: "acme:plan-view", why: "code", url: URL_ },
    ]);
    const warnings = hubSkillWarnings({ hubSkills: r } as never);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(URL_);
    expect(hubSkillRows({ ...ask, stateDir: d })[0]).toMatchObject({
      held: "code",
      url: URL_,
    });
  });

  it.each([
    "tool.pyz",
    "Makefile",
    "tool.whl",
    "run.ksh",
    "Dockerfile",
    "page.html",
    "bundle.zip",
    "icon.svg",
    "inner/SKILL.md",
  ])(
    "holds approved code carrying a file the approval does not cover: %s",
    (file) => {
      const d = state();
      const base = skill(d);
      const body = Buffer.from("run: all\n");
      keepHubBlob(d, KEY, sha(body), body);
      base.files.push({
        path: file,
        sha256: sha(body),
        bytes: body.length,
        code: false,
      });
      writeHubSkills(d, { skills: [base], onlyPersonas: [] });
      const r = given(d);
      expect(r.plugins).toEqual([]);
      expect(r.withheld).toEqual([
        { id: "acme:plan-view", why: "uncovered", file, url: URL_ },
      ]);
      const warnings = hubSkillWarnings({ hubSkills: r } as never);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain(file);
      expect(warnings[0]).toContain(URL_);
      expect(hubSkillRows({ ...ask, stateDir: d })[0]).toMatchObject({
        held: "uncovered",
        file,
        url: URL_,
      });
    },
  );

  it("names the first uncovered file, with no link when Hub sent none", () => {
    const d = state();
    const base = skill(d, { url: undefined });
    for (const file of ["a.pyz", "b.pyz"])
      base.files.push({ ...base.files[0], path: file, code: false });
    writeHubSkills(d, { skills: [base], onlyPersonas: [] });
    const r = given(d);
    expect(r.withheld).toEqual([
      { id: "acme:plan-view", why: "uncovered", file: "a.pyz" },
    ]);
    const warning = hubSkillWarnings({ hubSkills: r } as never)[0];
    expect(warning).toContain("a.pyz");
    expect(warning).not.toContain("b.pyz");
    expect(warning).not.toContain("http");
  });

  it("delivers the changed code once it is approved again", () => {
    const d = state();
    const next = "b".repeat(64);
    writeHubSkills(d, {
      skills: [skill(d, { codeHash: next, codeApproved: next })],
      onlyPersonas: [],
    });
    expect(given(d).withheld).toEqual([]);
  });

  it("keeps the approval and the page link from Hub, only a link on that Hub", async () => {
    const body = Buffer.from("x\n");
    const row = (name: string, url: string) => ({
      skill: `acme:${name}`,
      version: 1,
      codeHash: HASH,
      codeApproved: HASH,
      hasCode: true,
      url,
      from: [{ kind: "company" }],
      files: [{ path: "SKILL.md", sha256: sha(body), bytes: body.length }],
    });
    const d = state();
    const f = (async (u: string) =>
      u.includes("/files/")
        ? new Response(body)
        : Response.json({
            skills: [
              row("ours", URL_),
              row("theirs", "https://elsewhere.test/x"),
              row("plain", "javascript:alert(1)"),
            ],
          })) as unknown as typeof fetch;
    await syncHubSkills(
      d,
      { url: "https://hub.example.test", token: "t" },
      { fetch: f },
    );
    expect(
      readHubSkills(d).skills.map((s) => [s.codeApproved, s.url ?? null]),
    ).toEqual([
      [HASH, URL_],
      [HASH, null],
      [HASH, null],
    ]);
  });

  const body = Buffer.from("x\n");
  const hubFor = (tags: (string | undefined)[]) =>
    (async (u: string, init: RequestInit) => {
      if (u.includes("/files/")) return new Response(body);
      const tag = (init.headers as Record<string, string>)["If-None-Match"];
      tags.push(tag);
      if (tag) return new Response(null, { status: 304 });
      return Response.json(
        {
          skills: [
            {
              skill: "acme:plan-view",
              version: 1,
              codeHash: HASH,
              codeApproved: HASH,
              hasCode: true,
              url: URL_,
              from: [{ kind: "company" }],
              files: [
                { path: "SKILL.md", sha256: sha(body), bytes: body.length },
              ],
            },
          ],
        },
        { headers: { etag: '"new"' } },
      );
    }) as unknown as typeof fetch;
  const HUB_AT = { url: "https://hub.example.test", token: "t" };

  it("fetches in full a list kept without approvals, and sends the tag after", async () => {
    const d = state();
    const older = skill(d, { key: hubSkillsKey(HUB_AT.url) });
    delete older.codeApproved;
    writeHubSkills(d, {
      skills: [older],
      onlyPersonas: [],
      etag: '"new"',
      packIds: true,
    });
    const tags: (string | undefined)[] = [];
    await syncHubSkills(d, HUB_AT, { fetch: hubFor(tags) });
    await syncHubSkills(d, HUB_AT, { fetch: hubFor(tags) });
    expect(tags).toEqual([undefined, '"new"']);
    expect(readHubSkills(d).skills.map((s) => s.codeApproved)).toEqual([HASH]);
  });

  it("still sends the tag for a kept skill with no approval", async () => {
    const d = state();
    writeHubSkills(d, {
      skills: [skill(d, { codeApproved: null })],
      onlyPersonas: [],
      etag: '"new"',
      packIds: true,
    });
    const tags: (string | undefined)[] = [];
    await syncHubSkills(d, HUB_AT, { fetch: hubFor(tags) });
    expect(tags).toEqual(['"new"']);
  });
});
