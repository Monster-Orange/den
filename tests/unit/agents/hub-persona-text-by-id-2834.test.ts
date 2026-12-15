import { afterEach, describe, expect, it } from "@jest/globals";
import { createHash } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  missingPersonaCode,
  personaFor,
  recordedPersonaFields,
} from "../../../src/agents/persona-pin.js";
import type { AgentRecord } from "../../../src/shared/agents/records.js";
import { AgentError, resolveAgentsDeps } from "../../../src/agents/deps-cli.js";
import { noPersonaError } from "../../../src/agents/persona-missing.js";
import { syncHubPersonas } from "../../../src/hub-link/hub-personas.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { resumeAgent } from "../../../src/agents/lifecycle-cli.js";
import { startAgent } from "../../../src/agents/start-cli.js";
import { cleanupRigs, rig, type Rig } from "./helpers/rig.js";
import {
  hasHubText,
  hubKey,
  keepHubSettings,
  keepHubText,
  writeHubStatus,
  loadHubPersonas,
  offeredHubPersonas,
  pinnedHubPersona,
  writeHubOffers,
  type HubPersonaText,
} from "../../../src/shared/agents/hub-personas.js";

const dirs: string[] = [];
afterEach(cleanupRigs);
afterEach(() => {
  for (const d of dirs.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});
const state = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-2834-"));
  dirs.push(d);
  return d;
};
const MARK_A = "mark-a-2834";
const MARK_B = "mark-b-2834";
const MARK_OLD = "mark-old-2834";
const KEY = hubKey("https://hub.example.test");

const persona = (id: string, said: string): HubPersonaText => ({
  id,
  slug: "release",
  version: 1,
  name: "Release",
  summary: "About release",
  instructions: said,
});
const serve = (d: string, p: HubPersonaText) => {
  if (!hasHubText(d, KEY, p)) keepHubText(d, KEY, p);
  writeHubOffers(d, KEY, [p]);
};
const said = (d: string) => offeredHubPersonas(d)[0]?.persona.prompt ?? "";

describe("2834: Hub persona text is kept per Hub persona id", () => {
  it("a second persona with the same short name and version gets its own text", () => {
    const d = state();
    serve(d, persona("hub-id-a", MARK_A));
    expect(said(d).includes(MARK_A)).toBe(true);
    expect(hasHubText(d, KEY, persona("hub-id-b", "x"))).toBe(false);
    serve(d, persona("hub-id-b", MARK_B));
    const got = said(d);
    expect(got.includes(MARK_B)).toBe(true);
    expect(got.includes(MARK_A)).toBe(false);
  });

  it("serving the first persona again still gives its own text", () => {
    const d = state();
    serve(d, persona("hub-id-a", MARK_A));
    serve(d, persona("hub-id-b", MARK_B));
    serve(d, persona("hub-id-a", MARK_A));
    expect(said(d).includes(MARK_A)).toBe(true);
  });

  it("an old-named file is never used for an offer that has a Hub id", () => {
    const d = state();
    const dir = path.join(d, "hub-personas", KEY);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "release@1.md"),
      `---\nid: hub.release\ndisplay_name: Release\ndescription: old\npersona_version: '1'\n---\n\n${MARK_OLD}\n`,
    );
    const p = persona("hub-id-b", MARK_B);
    expect(hasHubText(d, KEY, p)).toBe(false);
    writeHubOffers(d, KEY, [p]);
    expect(offeredHubPersonas(d)).toEqual([]);
  });

  it("an agent pinned to a version kept under the old name still finds its text", () => {
    const d = state();
    const dir = path.join(d, "hub-personas", KEY);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "release@1.md"),
      `---\nid: hub.release\ndisplay_name: Release\ndescription: old\npersona_version: '1'\n---\n\n${MARK_OLD}\n`,
    );
    const hash = pinnedHashOfLegacy(d);
    expect(
      pinnedHubPersona(d, "hub.release", 1, hash)?.prompt?.includes(MARK_OLD),
    ).toBe(true);
  });

  it("an agent pinned to a version kept under the new name finds its text", () => {
    const d = state();
    serve(d, persona("hub-id-a", MARK_A));
    const hash = offeredHubPersonas(d)[0].persona.hash ?? "";
    expect(
      pinnedHubPersona(d, "hub.release", 1, hash)?.prompt?.includes(MARK_A),
    ).toBe(true);
  });
});

describe("2834: upgrade, an agent with no pin and an old-named text, Hub unreachable", () => {
  const legacy = (d: string) => {
    const dir = path.join(d, "hub-personas", KEY);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "release@1.md"),
      `---\nid: hub.release\ndisplay_name: Release\ndescription: old\npersona_version: '1'\n---\n\n${MARK_OLD}\n`,
    );
  };
  const rec = { persona: "hub.release" } as AgentRecord;
  const all = (d: string) => new Map(loadHubPersonas(d).map((p) => [p.id, p]));

  it("finds no persona, so the start is refused and no text is given", () => {
    const d = state();
    legacy(d);
    writeHubOffers(d, KEY, [persona("hub-id-b", MARK_B)]);
    expect(all(d).size).toBe(0);
    expect(personaFor({ stateDir: () => d }, rec, all(d))).toBeUndefined();
  });

  it("once Hub is reachable again the persona has its own text", () => {
    const d = state();
    legacy(d);
    serve(d, persona("hub-id-b", MARK_B));
    const got = personaFor({ stateDir: () => d }, rec, all(d));
    expect(got?.prompt?.includes(MARK_B)).toBe(true);
    expect(got?.prompt?.includes(MARK_OLD)).toBe(false);
  });
});

describe("2834: an agent pinned to one persona never moves to another that takes its short name", () => {
  const all = (d: string) => new Map(loadHubPersonas(d).map((p) => [p.id, p]));
  const recOf = (d: string, withTag = true) => {
    const p = offeredHubPersonas(d)[0].persona;
    return {
      persona: "hub.release",
      personaPin: 1,
      personaHash: p.hash,
      ...(withTag ? recordedPersonaFields(p) : {}),
    } as AgentRecord;
  };
  const legacyRec = (d: string) => {
    const file = path.join(d, "hub-personas", KEY, "release@1.md");
    return {
      persona: "hub.release",
      personaPin: 1,
      personaHash: createHash("sha256")
        .update(fs.readFileSync(file, "utf-8"))
        .digest("hex"),
    } as AgentRecord;
  };
  const prompt = (d: string, rec: AgentRecord) =>
    personaFor({ stateDir: () => d }, rec, all(d))?.prompt ?? "";

  it("B at the same version: stays on A's text", () => {
    const d = state();
    serve(d, persona("hub-id-a", MARK_A));
    const rec = recOf(d);
    serve(d, persona("hub-id-b", MARK_B));
    expect(prompt(d, rec).includes(MARK_A)).toBe(true);
    expect(prompt(d, rec).includes(MARK_B)).toBe(false);
  });

  it("B at a newer version: stays on A's text", () => {
    const d = state();
    serve(d, persona("hub-id-a", MARK_A));
    const rec = recOf(d);
    serve(d, { ...persona("hub-id-b", MARK_B), version: 2 });
    expect(prompt(d, rec).includes(MARK_A)).toBe(true);
    expect(prompt(d, rec).includes(MARK_B)).toBe(false);
  });

  it("pinned under the old file name, B at the same version: stays on A's text", () => {
    const d = state();
    const dir = path.join(d, "hub-personas", KEY);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "release@1.md"),
      `---\nid: hub.release\ndisplay_name: Release\ndescription: old\npersona_version: '1'\n---\n\n${MARK_A}\n`,
    );
    const rec = legacyRec(d);
    serve(d, persona("hub-id-b", MARK_B));
    expect(prompt(d, rec).includes(MARK_A)).toBe(true);
    expect(prompt(d, rec).includes(MARK_B)).toBe(false);
  });

  it("pinned under the old name to the text Hub offers now: follows newer versions and records the Hub id", () => {
    const d = state();
    serve(d, persona("hub-id-a", MARK_A));
    const tagged = fs
      .readdirSync(path.join(d, "hub-personas", KEY))
      .find((n) => /^release@1\.[0-9a-f]{12}\.md$/.test(n))!;
    fs.copyFileSync(
      path.join(d, "hub-personas", KEY, tagged),
      path.join(d, "hub-personas", KEY, "release@1.md"),
    );
    const rec = legacyRec(d);
    serve(d, { ...persona("hub-id-a", MARK_B), version: 2 });
    const got = personaFor({ stateDir: () => d }, rec, all(d));
    expect(got?.prompt?.includes(MARK_B)).toBe(true);
    expect(recordedPersonaFields(got!).personaHubTag).toMatch(/^[0-9a-f]{12}$/);
  });

  it("pinned under the old name to text Hub does not offer: keeps its own text, whatever version is offered", () => {
    const d = state();
    const dir = path.join(d, "hub-personas", KEY);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "release@1.md"),
      `---\nid: hub.release\ndisplay_name: Release\ndescription: old\npersona_version: '1'\n---\n\n${MARK_A}\n`,
    );
    const rec = legacyRec(d);
    serve(d, persona("hub-id-b", MARK_B));
    serve(d, { ...persona("hub-id-b", MARK_B), version: 2 });
    expect(prompt(d, rec).includes(MARK_A)).toBe(true);
    expect(prompt(d, rec).includes(MARK_B)).toBe(false);
  });

  it("the same persona at a newer version is taken", () => {
    const d = state();
    serve(d, persona("hub-id-a", MARK_A));
    const rec = recOf(d);
    serve(d, { ...persona("hub-id-a", MARK_B), version: 2 });
    expect(prompt(d, rec).includes(MARK_B)).toBe(true);
  });
});

describe("2834: what the person is told when no persona is found", () => {
  it("waiting for Hub: offered but its text isn't here, or Hub can't be reached", () => {
    const d = state();
    writeHubOffers(d, KEY, [persona("hub-id-b", MARK_B)]);
    expect(missingPersonaCode(d, "hub.release")).toBe(
      "persona_waiting_for_hub",
    );
    const e = state();
    writeHubStatus(e, "unreachable");
    expect(missingPersonaCode(e, "hub.release")).toBe(
      "persona_waiting_for_hub",
    );
  });

  it("the refusal carries the waiting code only for a Hub persona Den can't get yet", () => {
    const e = state();
    writeHubStatus(e, "unreachable");
    const gone = new AgentError("x", { code: "persona_gone" });
    expect(noPersonaError(e, "hub.release", "agent a's", gone).code).toBe(
      "persona_waiting_for_hub",
    );
    expect(noPersonaError(e, "builder", "agent a's", gone).code).toBe(
      "persona_gone",
    );
  });

  it("gone: Hub answered and does not offer it, or it never was a Hub persona", () => {
    const d = state();
    writeHubStatus(d, "ok");
    expect(missingPersonaCode(d, "hub.release")).toBe("persona_gone");
    expect(missingPersonaCode(d, "builder")).toBe("persona_gone");
  });
});

describe("2834: the sync checks the fetched text is the listed persona's", () => {
  const hubWith = (listed: string, fetched: string, version = 1) =>
    (async (input: string | URL) => {
      const u = new URL(String(input));
      const row = (id: string) => ({
        slug: "release",
        version: 1,
        name: "Release",
        summary: "About release",
        id,
      });
      if (u.pathname === "/api/personas")
        return Response.json({ personas: [row(listed)] });
      return Response.json({ ...row(fetched), version, body: MARK_B });
    }) as unknown as typeof fetch;
  const HUB = { url: "https://hub.example.test", token: "t" };

  it("keeps nothing when the fetched text's Hub id differs from the list's", async () => {
    const d = state();
    await syncHubPersonas(d, HUB, { fetch: hubWith("hub-id-a", "hub-id-b") });
    expect(offeredHubPersonas(d)).toEqual([]);
  });

  it("keeps nothing when the fetched text's version differs from the list's", async () => {
    const d = state();
    await syncHubPersonas(d, HUB, {
      fetch: hubWith("hub-id-a", "hub-id-a", 2),
    });
    expect(offeredHubPersonas(d)).toEqual([]);
  });

  it("keeps the text when the ids match", async () => {
    const d = state();
    await syncHubPersonas(d, HUB, { fetch: hubWith("hub-id-a", "hub-id-a") });
    expect(offeredHubPersonas(d)[0]?.persona.prompt.includes(MARK_B)).toBe(
      true,
    );
  });
});

describe("2834: a saved agent reads only its own persona's file", () => {
  const served = (d: string, p: HubPersonaText, model: string) => {
    serve(d, p);
    keepHubSettings(d, KEY, p, { model });
  };
  const all = (d: string) => new Map(loadHubPersonas(d).map((x) => [x.id, x]));

  it.each([
    ["hub-id-a", "hub-id-b"],
    ["hub-id-b", "hub-id-a"],
  ])("same text under two ids: %s stays itself beside %s", (a, b) => {
    const d = state();
    const dirs = { stateDir: () => d };
    served(d, persona(a, MARK_A), "model-first");
    let rec = {
      ...recordedPersonaFields(all(d).get("hub.release")!),
    } as AgentRecord;
    const tag = rec.personaHubTag;
    served(d, persona(b, MARK_A), "model-second");
    const one = personaFor(dirs, rec, all(d))!;
    rec = { ...rec, ...recordedPersonaFields(one) };
    served(d, { ...persona(b, MARK_B), version: 2 }, "model-second");
    const two = personaFor(dirs, rec, all(d))!;
    expect(rec.personaHubTag).toBe(tag);
    expect(one.model).toBe("model-first");
    expect(two.prompt.includes(MARK_B)).toBe(false);
    expect(two.prompt.includes(MARK_A)).toBe(true);
  });
});

describe("2834: start and resume hold an agent whose Hub text is not here", () => {
  const WAITING = { code: "persona_waiting_for_hub", status: 409 };
  const offerWithoutText = (d: string) =>
    writeHubOffers(d, KEY, [persona("hub-id-a", MARK_A)]);
  const start = (r: Rig) =>
    cmdAgents(["start", "-w", "north", "--persona", "hub.release"], r.deps);

  it("a real start refuses", async () => {
    const r = await rig();
    offerWithoutText(r.stateDir);
    await expect(
      startAgent(resolveAgentsDeps(r.deps), {
        workspace: "north",
        persona: "hub.release",
      }),
    ).rejects.toMatchObject(WAITING);
  });

  it("a real resume refuses", async () => {
    const r = await rig();
    r.deps.stopWaitMs = 3_000;
    serve(r.stateDir, persona("hub-id-a", MARK_A));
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
    expect(await start(r)).toBe(0);
    expect(await cmdAgents(["stop", "hub.release"], r.deps)).toBe(0);
    const dir = path.join(r.stateDir, "hub-personas", KEY);
    for (const f of fs.readdirSync(dir))
      if (f.startsWith("release@")) fs.rmSync(path.join(dir, f));
    await expect(
      resumeAgent(resolveAgentsDeps(r.deps), "hub.release"),
    ).rejects.toMatchObject(WAITING);
  });
});

function pinnedHashOfLegacy(d: string): string {
  const file = path.join(d, "hub-personas", KEY, "release@1.md");
  return createHash("sha256")
    .update(fs.readFileSync(file, "utf-8"))
    .digest("hex");
}
