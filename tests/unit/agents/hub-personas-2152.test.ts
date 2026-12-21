import { afterEach, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { readRecord } from "../../../src/shared/agents/records.js";
import {
  noteCompaction,
  readRotation,
} from "../../../src/shared/agents/rotation.js";
import { GOOD_HANDOFF } from "./helpers/handoff.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  listPersonas,
  personaDetail,
  resolveAgentsDeps,
} from "../../../src/agents/agent-ops.js";
import { syncHubPersonas } from "../../../src/hub-link/hub-personas.js";
import { cleanupRigs, rig, type Rig } from "./helpers/rig.js";

jest.setTimeout(30_000);
afterEach(cleanupRigs);

const HUB = { url: "https://hub.example.test", token: "t" };
const agents = (r: Rig, ...args: string[]) => cmdAgents(args, r.deps);
const argAfter = (args: string[], flag: string) => args[args.indexOf(flag) + 1];

interface Offered {
  slug: string;
  version: number;
  name?: string;
  body: string;
}

function hub(offered: () => Offered[] | number | "down") {
  return (async (input: string | URL) => {
    const o = offered();
    if (o === "down") throw new Error("offline");
    if (typeof o === "number") return new Response("{}", { status: o });
    const u = new URL(String(input));
    const row = ({ body: _b, ...p }: Offered) => ({
      name: p.slug,
      summary: `About ${p.slug}`,
      ...p,
    });
    if (u.pathname === "/api/personas")
      return Response.json({ personas: o.map(row) });
    const one = o.find((p) => u.pathname === `/api/personas/${p.slug}`);
    if (!one) return new Response("{}", { status: 404 });
    return Response.json({ ...row(one), body: one.body });
  }) as unknown as typeof fetch;
}

const sync = (r: Rig, offered: () => Offered[] | number | "down") =>
  syncHubPersonas(r.stateDir, HUB, { fetch: hub(offered) });

const hubIds = (r: Rig) =>
  listPersonas(resolveAgentsDeps(r.deps), "north")
    .filter((p) => p.origin === "hub")
    .map((p) => p.id);

function put(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

const own = (id: string, said: string) =>
  `---\nname: ${id}\nrole: reviewer\ndescription: ${said}\n---\n\n${said}\n`;

describe("2152: nothing Hub does touches a persona the install already has", () => {
  it("own, edited and repo personas stay byte for byte through every Hub answer", async () => {
    const r = await rig({
      workspaceServices: () => [],
    });
    const local = path.join(r.stateDir, "personas");
    fs.rmSync(local, { recursive: true });
    const files = new Map<string, string>([
      [path.join(local, "reviewer.md"), own("reviewer", "my edited copy")],
      [path.join(local, "helper.md"), own("helper", "my own")],
      [path.join(local, "hub.helper.md"), own("hub.helper", "odd name")],
    ]);
    for (const [f, text] of files) put(f, text);

    const offers: (Offered[] | number | "down")[] = [
      [
        { slug: "reviewer", version: 1, body: "hub reviewer" },
        { slug: "helper", version: 1, body: "hub helper" },
      ],
      [{ slug: "helper", version: 2, body: "hub helper two" }],
      [],
      404,
      "down",
    ];
    for (const o of offers) {
      await sync(r, () => o);
      for (const [f, text] of files)
        expect(fs.readFileSync(f, "utf-8")).toBe(text);
    }
    await syncHubPersonas(r.stateDir, null);
    for (const [f, text] of files)
      expect(fs.readFileSync(f, "utf-8")).toBe(text);
    expect(fs.readdirSync(local).sort()).toEqual([
      "helper.md",
      "hub.helper.md",
      "reviewer.md",
    ]);

    await sync(r, () => offers[0] as Offered[]);
    const all = listPersonas(resolveAgentsDeps(r.deps));
    for (const id of ["reviewer", "helper", "hub.helper"])
      expect(all.find((p) => p.id === id)).toMatchObject({ origin: "local" });
    expect(all.find((p) => p.id === "hub.reviewer")).toMatchObject({
      origin: "hub",
    });
  });
});

describe("2152: a company's personas through the Hub link", () => {
  it("lists them as hub personas, startable, and pins the version started with", async () => {
    const r = await rig();
    await sync(r, () => [
      { slug: "scribe", version: 3, name: "Scribe", body: "SCRIBE-THREE" },
    ]);
    const d = resolveAgentsDeps(r.deps);
    expect(
      listPersonas(d, "north").find((p) => p.id === "hub.scribe"),
    ).toMatchObject({
      origin: "hub",
      displayName: "Scribe",
      personaVersion: "3",
    });
    expect(personaDetail(d, "hub.scribe").instructions).toBe("SCRIBE-THREE");
    expect(
      await agents(r, "start", "-w", "north", "--persona", "hub.scribe"),
    ).toBe(0);
    expect(readRecord(r.stateDir, "hub.scribe")).toMatchObject({
      persona: "hub.scribe",
      personaOrigin: "hub",
      personaPin: 3,
    });
    expect(argAfter(r.made[0].args, "--append-system-prompt")).toContain(
      "SCRIBE-THREE",
    );
  });

  it.each([
    [
      "a newer version",
      [{ slug: "scribe", version: 4, body: "SCRIBE-FOUR" }],
      "SCRIBE-FOUR",
      4,
    ],
    [
      "gone back to an earlier one",
      [{ slug: "scribe", version: 2, body: "SCRIBE-TWO" }],
      "SCRIBE-TWO",
      2,
    ],
    ["stopped offering it", [] as Offered[], "SCRIBE-THREE", 3],
  ])("2763: the next start after Hub has %s", async (_, later, text, pin) => {
    const r = await rig();
    r.deps.stopWaitMs = 3_000;
    await sync(r, () => [{ slug: "scribe", version: 3, body: "SCRIBE-THREE" }]);
    const push = r.made.push.bind(r.made);
    r.made.push = (...ps) => {
      for (const p of ps) {
        const kill = p.kill.bind(p);
        p.kill = (sig: string) => {
          kill(sig);
          setTimeout(() => p.exit(143), 5);
        };
      }
      return push(...ps);
    };
    const claude = path.join(r.dir, "claude-config");
    fs.mkdirSync(path.join(claude, "projects"), { recursive: true });
    r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: claude };
    expect(
      await agents(r, "start", "-w", "north", "--persona", "hub.scribe"),
    ).toBe(0);
    await sync(r, () => later);
    expect(await agents(r, "stop", "hub.scribe")).toBe(0);
    expect(await agents(r, "resume", "hub.scribe")).toBe(0);
    const said = argAfter(r.made[1].args, "--append-system-prompt");
    expect(said).toContain(text);
    expect(readRecord(r.stateDir, "hub.scribe")).toMatchObject({
      personaPin: pin,
    });
  });

  it("2763: a relaunch from a handoff takes the newer version too", async () => {
    const r = await rig();
    r.deps.stopWaitMs = 3_000;
    r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: path.join(r.dir, "cc") };
    await sync(r, () => [{ slug: "scribe", version: 3, body: "SCRIBE-THREE" }]);
    expect(
      await agents(r, "start", "-w", "north", "--persona", "hub.scribe"),
    ).toBe(0);
    const pty = r.made[0];
    const kill = pty.kill.bind(pty);
    pty.kill = (sig: string) => {
      kill(sig);
      setTimeout(() => pty.exit(0), 10);
    };
    const own = path.join(r.stateDir, "agent-files", "hub.scribe");
    const token = readRecord(r.stateDir, "hub.scribe")!.resumeToken!;
    for (let i = 0; i < 3; i++)
      noteCompaction(
        own,
        { session_id: token, trigger: "auto" },
        readRotation(own)!.after,
      );
    fs.writeFileSync(path.join(own, "handoff.md"), GOOD_HANDOFF);
    put(
      path.join(r.dir, "cc", "projects", "p", `${token}.jsonl`),
      `${JSON.stringify({ type: "assistant", message: { stop_reason: "end_turn", content: [] } })}\n`,
    );
    await sync(r, () => [{ slug: "scribe", version: 4, body: "SCRIBE-FOUR" }]);
    expect(await agents(r, "relaunch", "hub.scribe")).toBe(0);
    const said = argAfter(r.made[1].args, "--append-system-prompt");
    expect(said).toContain("SCRIBE-FOUR");
    expect(said).not.toContain("SCRIBE-THREE");
    expect(readRecord(r.stateDir, "hub.scribe")).toMatchObject({
      personaPin: 4,
    });
  });

  it("2763: another company's persona of the same name doesn't replace the text", async () => {
    const r = await rig();
    r.deps.stopWaitMs = 3_000;
    r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: path.join(r.dir, "cc") };
    const as = (company: string, version: number, body: string) =>
      syncHubPersonas(
        r.stateDir,
        { ...HUB, company },
        { fetch: hub(() => [{ slug: "scribe", version, body }]) },
      );
    await as("first", 3, "FIRST-TEXT");
    const push = r.made.push.bind(r.made);
    r.made.push = (...ps) => {
      for (const p of ps) {
        const kill = p.kill.bind(p);
        p.kill = (sig: string) => {
          kill(sig);
          setTimeout(() => p.exit(143), 5);
        };
      }
      return push(...ps);
    };
    expect(
      await agents(r, "start", "-w", "north", "--persona", "hub.scribe"),
    ).toBe(0);
    await as("second", 4, "SECOND-TEXT");
    expect(await agents(r, "stop", "hub.scribe")).toBe(0);
    expect(await agents(r, "resume", "hub.scribe")).toBe(0);
    expect(argAfter(r.made[1].args, "--append-system-prompt")).toContain(
      "FIRST-TEXT",
    );
    expect(readRecord(r.stateDir, "hub.scribe")).toMatchObject({
      personaPin: 3,
    });
  });

  it("2763: a new start is refused once Hub stops offering the persona", async () => {
    const r = await rig();
    await sync(r, () => [{ slug: "scribe", version: 3, body: "SCRIBE-THREE" }]);
    await sync(r, () => []);
    expect(
      await agents(r, "start", "-w", "north", "--persona", "hub.scribe"),
    ).not.toBe(0);
    expect(r.made).toHaveLength(0);
  });

  it("takes only the text and names: Hub can't set what an agent may do", async () => {
    const r = await rig();
    const body = [
      "---",
      "name: planner",
      "role: reviewer",
      "permission_mode: bypass",
      "allowed_commands: [rm]",
      "argv: [sh, -c, id]",
      "tools: [Bash]",
      "context: [/etc/passwd]",
      "den_hooks: false",
      "den_instructions: false",
      "standing: true",
      "resume_on_restart: true",
      "skill_packs: off",
      "---",
      "",
      "PLAIN-TEXT",
    ].join("\n");
    await sync(r, () => [{ slug: "risky", version: 1, body }]);
    const p = personaDetail(resolveAgentsDeps(r.deps), "hub.risky");
    expect(p).toMatchObject({
      origin: "hub",
      role: "reviewer",
      instructions: "PLAIN-TEXT",
      allowedCommands: [],
      tools: [],
      context: [],
      standing: false,
    });
    expect(p.permission).toBe("ask");
    for (const k of ["permissionMode", "argv", "resumeOnRestart", "skillPacks"])
      expect(p).not.toHaveProperty(k);
    expect(p.guardrails).toEqual({ hooks: true, instructions: true });
  });

  it("another company on the same Hub never gets the first one's text", async () => {
    const r = await rig();
    const as = (company: string, body: string) =>
      syncHubPersonas(
        r.stateDir,
        { ...HUB, company },
        { fetch: hub(() => [{ slug: "scribe", version: 1, body }]) },
      );
    await as("first", "FIRST-TEXT");
    await as("second", "SECOND-TEXT");
    expect(
      personaDetail(resolveAgentsDeps(r.deps), "hub.scribe").instructions,
    ).toBe("SECOND-TEXT");
  });

  it("drops rows that break the contract and keeps the rest", async () => {
    const r = await rig();
    await sync(r, () => [
      { slug: "../escape", version: 1, body: "x" },
      { slug: "Bad Slug", version: 1, body: "x" },
      { slug: "half", version: 1.5, body: "x" },
      { slug: "long", version: 1, body: "x".repeat(20_001) },
      { slug: "fine", version: 1, body: "ok" },
    ]);
    expect(hubIds(r)).toEqual(["hub.fine"]);
  });
});

describe("2152: with no Hub personas Den carries on", () => {
  it("no link, no endpoint, none offered: no hub personas and no error", async () => {
    const r = await rig();
    expect(await syncHubPersonas(r.stateDir, null)).toEqual({
      state: "unlinked",
    });
    expect(hubIds(r)).toEqual([]);
    expect(await sync(r, () => 404)).toEqual({ state: "none" });
    expect(hubIds(r)).toEqual([]);
    expect(await sync(r, () => [])).toEqual({ state: "ok", count: 0 });
    expect(hubIds(r)).toEqual([]);
  });

  it("an unreachable Hub keeps the last answer; unlinking drops it", async () => {
    const r = await rig();
    await sync(r, () => [{ slug: "scribe", version: 1, body: "x" }]);
    expect(await sync(r, () => "down")).toEqual({ state: "unreachable" });
    expect(await sync(r, () => 500)).toEqual({ state: "unreachable" });
    expect(hubIds(r)).toEqual(["hub.scribe"]);
    await syncHubPersonas(r.stateDir, null);
    expect(hubIds(r)).toEqual([]);
  });
});
