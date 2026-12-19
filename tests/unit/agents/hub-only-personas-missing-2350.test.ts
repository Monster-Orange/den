import { afterEach, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { resolveAgentsDeps } from "../../../src/agents/agent-ops.js";
import { personaFor } from "../../../src/agents/persona-pin.js";
import { reconcileAgentPersonas } from "../../../src/agents/persona-reconcile.js";
import { personas } from "../../../src/agents/personas-cli.js";
import { NotificationStore } from "../../../src/notifications/notifications.js";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { readRecord, writeRecord } from "../../../src/shared/agents/records.js";
import { SERVER_SCOPE } from "../../../src/shared/agents/server-agent.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { hubOffers } from "./helpers/hub-offers.js";
import { cleanupRigs, rig, type Rig } from "./helpers/rig.js";

jest.setTimeout(60_000);
afterEach(cleanupRigs);

const front = (id: string) =>
  `---\nname: ${id}\nrole: reviewer\ndescription: mine\n---\n\n`;

function put(dir: string, id: string, body: string): string {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${id}.md`);
  fs.writeFileSync(file, `${front(id)}${body}\n`);
  return file;
}

const hubText = (slug: string) => [slug, "from", "Hub"].join(" ");

const PACK_TEXT = "BODY-pack-51aa\n\nRULES-appended-c07d";

function packRig2(r: Rig, id = "reviewer"): string {
  const dir = path.join(r.dir, "pack");
  r.config.personaPacks = [dir];
  return put(dir, id, PACK_TEXT);
}

function packRig(r: Rig, id = "reviewer"): string {
  fs.rmSync(path.join(r.stateDir, "personas"), { recursive: true });
  return packRig2(r, id);
}

const agents = (r: Rig, ...args: string[]) => cmdAgents(args, r.deps);

const startOn = async (r: Rig, persona: string, id: string) =>
  expect(
    await agents(r, "start", "-w", "north", "--persona", persona, "--id", id),
  ).toBe(0);

const notes = (r: Rig) =>
  new NotificationStore(r.stateDir)
    .list()
    .filter((n) => n.msg?.key === "bell.m.personaGone");

const run = (r: Rig) => reconcileAgentPersonas(resolveAgentsDeps(r.deps));

const settle = () => new Promise((res) => setTimeout(res, 150));

async function prompt(r: Rig, id: string): Promise<void> {
  const rec = readRecord(r.stateDir, id)!;
  const c = await connectHost(sessionPaths(r.stateDir).socket);
  c.write((rec.session as { id: string }).id, Buffer.from("go\r"));
  await settle();
  c.close();
  const claude = path.join(r.dir, "claude-config");
  const dir = path.join(claude, "projects", "-work");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, `${readRecord(r.stateDir, id)!.resumeToken}.jsonl`),
    "{}\n",
  );
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: claude };
}

function launched(args: string[]) {
  const settings = args[args.indexOf("--settings") + 1]!;
  const json = JSON.parse(fs.readFileSync(settings, "utf-8")) as {
    hooks?: { PreToolUse?: { matcher?: string }[] };
  };
  return {
    matchers: (json.hooks?.PreToolUse ?? []).map((h) => h.matcher),
    text: args.join("\n"),
  };
}

describe("2350: a pack persona that Hub also offers", () => {
  it("is neither moved nor flagged, and its record is unchanged", async () => {
    const r = await rig();
    packRig(r);
    await startOn(r, "reviewer", "a1");
    await hubOffers(r, ["reviewer"]);
    const before = readRecord(r.stateDir, "a1");
    const out = run(r);
    expect(out).toEqual({ moved: [], flagged: [] });
    expect(readRecord(r.stateDir, "a1")).toEqual(before);
  });

  it("starts and resumes with Den's hooks, the pack's text and its rules", async () => {
    const r = await rig();
    packRig(r);
    r.config.packGuardrails = [{ hooks: true, instructions: true }];
    await hubOffers(r, ["reviewer"]);
    await startOn(r, "reviewer", "a1");
    await prompt(r, "a1");
    expect(await agents(r, "stop", "a1")).toBe(0);
    r.made[0]!.exit(0);
    await settle();
    expect(await agents(r, "resume", "a1")).toBe(0);
    expect(r.made).toHaveLength(2);
    for (const p of r.made) {
      const l = launched(p.args);
      expect(l.matchers).toContain("Bash|Read");
      expect(l.text).toContain("BODY-pack-51aa");
      expect(l.text).toContain("RULES-appended-c07d");
      expect(l.text).not.toContain(hubText("reviewer"));
    }
  });
});

const repoDir = (r: Rig, repo: string) =>
  path.join(r.wsDir("north"), repo, ".den", "personas");

async function twoRepos(failing: { now: boolean } = { now: false }) {
  let wsDir: (ws: string) => string = () => "";
  const r = await rig({
    workspaceServices: (ws) => {
      if (failing.now) throw new Error("services_unreadable");
      return ws === "north"
        ? ["notes", "shop"].map((n) => ({
            address: n,
            path: path.join(wsDir("north"), n),
          }))
        : [];
    },
  });
  wsDir = r.wsDir;
  fs.rmSync(path.join(r.stateDir, "personas"), { recursive: true });
  for (const n of ["notes", "shop"])
    fs.mkdirSync(path.join(r.wsDir("north"), n), { recursive: true });
  return r;
}

describe("2350: a file that is missing for a moment never moves its agent", () => {
  it.each(["distribution", "project"])("a %s persona", async (origin) => {
    const r = await twoRepos();
    const file =
      origin === "distribution"
        ? packRig2(r)
        : put(repoDir(r, "shop"), "reviewer", PACK_TEXT);
    await startOn(r, "reviewer", "a1");
    await hubOffers(r, ["reviewer"]);
    const before = readRecord(r.stateDir, "a1");
    expect(before).toMatchObject({ personaOrigin: origin });
    fs.renameSync(file, `${file}.away`);
    const d = resolveAgentsDeps(r.deps);
    expect(run(r)).toEqual({ moved: [], flagged: [] });
    expect(personaFor(d, before!, personas(d, "north"))).toBeUndefined();
    fs.renameSync(`${file}.away`, file);
    expect(run(r)).toEqual({ moved: [], flagged: [] });
    fs.renameSync(file, `${file}.away`);
    expect(run(r)).toEqual({ moved: [], flagged: [] });
    expect(readRecord(r.stateDir, "a1")).toEqual(before);
    expect(notes(r)).toHaveLength(0);
  });

  it("one failed read of the project's services moves and notes nothing", async () => {
    const failing = { now: false };
    const r = await twoRepos(failing);
    put(repoDir(r, "shop"), "reviewer", PACK_TEXT);
    await startOn(r, "reviewer", "a1");
    await hubOffers(r, ["reviewer"]);
    const before = readRecord(r.stateDir, "a1");
    failing.now = true;
    expect(run(r)).toEqual({ moved: [], flagged: [] });
    failing.now = false;
    expect(run(r)).toEqual({ moved: [], flagged: [] });
    expect(readRecord(r.stateDir, "a1")).toEqual(before);
    expect(notes(r)).toHaveLength(0);
  });
});

describe("2350: a project persona in one of the project's two repos", () => {
  it("stays put over three runs and resumes with the project's text", async () => {
    const r = await twoRepos();
    put(repoDir(r, "shop"), "den-worker", PACK_TEXT);
    r.config.agents = { a1: { grants: [] } };
    await startOn(r, "den-worker", "a1");
    await hubOffers(r, ["den-worker"]);
    const before = readRecord(r.stateDir, "a1");
    for (let i = 0; i < 3; i++)
      expect(run(r)).toEqual({ moved: [], flagged: [] });
    expect(readRecord(r.stateDir, "a1")).toEqual(before);
    await prompt(r, "a1");
    expect(await agents(r, "stop", "a1")).toBe(0);
    r.made[0]!.exit(0);
    await settle();
    expect(await agents(r, "resume", "a1")).toBe(0);
    expect(launched(r.made[1]!.args).text).toContain("BODY-pack-51aa");
    expect(launched(r.made[1]!.args).text).not.toContain(hubText("den-worker"));
  });
});

describe("2350: a project persona the project's repos no longer hold", () => {
  it("is logged once, on the second run, with no gone note", async () => {
    const r = await twoRepos();
    const file = put(repoDir(r, "shop"), "reviewer", PACK_TEXT);
    await startOn(r, "reviewer", "a1");
    await hubOffers(r, ["reviewer"]);
    fs.rmSync(file);
    const before = readRecord(r.stateDir, "a1");
    const said: string[] = [];
    const spy = jest
      .spyOn(process.stderr, "write")
      .mockImplementation((c: string | Uint8Array) => {
        said.push(String(c));
        return true;
      });
    try {
      for (let i = 0; i < 3; i++) expect(run(r).moved).toEqual([]);
    } finally {
      spy.mockRestore();
    }
    expect(readRecord(r.stateDir, "a1")).toEqual(before);
    expect(notes(r)).toHaveLength(0);
    expect(said.filter((l) => l.includes("agent=a1"))).toEqual([
      "persona_not_in_project agent=a1 persona=reviewer\n",
    ]);
  });
});

describe("2350: the server agent", () => {
  it("is neither moved nor flagged", async () => {
    const r = await rig();
    await startOn(r, "reviewer", "a1");
    const rec = readRecord(r.stateDir, "a1")!;
    writeRecord(r.stateDir, {
      ...rec,
      workspace: SERVER_SCOPE,
      persona: "server",
      personaOrigin: "builtin",
    });
    fs.rmSync(path.join(r.stateDir, "personas"), { recursive: true });
    await hubOffers(r, ["server"]);
    const before = readRecord(r.stateDir, "a1");
    expect(run(r)).toEqual({ moved: [], flagged: [] });
    expect(run(r)).toEqual({ moved: [], flagged: [] });
    expect(readRecord(r.stateDir, "a1")).toEqual(before);
  });
});
