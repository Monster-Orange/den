import { afterEach, describe, expect, it } from "@jest/globals";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildPluginDir } from "../../../../src/projects/skill-packs/build";
import {
  HUB_SKILL_RUNTIMES,
  SKILL_PACK_CONVERTERS,
  SKILL_PACK_RUNTIMES,
} from "../../../../src/projects/skill-packs/converters";
import { agentSkillPacks } from "../../../../src/projects/skill-packs/launch";
import { readPacks } from "../../../../src/projects/skill-packs/pin";

const PACKS_DIR = path.resolve(__dirname, "../../../../skill-packs");
const pin = readPacks(PACKS_DIR).pstack!;

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) {
    for (const f of fs.readdirSync(d, { recursive: true }) as string[])
      fs.chmodSync(path.join(d, f), 0o700);
    fs.rmSync(d, { recursive: true, force: true });
  }
});
const tmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-2974-"));
  dirs.push(d);
  return d;
};

const ON = {
  on: true,
  packs: { pstack: { on: true, skills: ["tdd"], exclude: [] } },
} as never;

describe("issue 2974: one converter per runtime", () => {
  it("every runtime in the list has a converter, and every converter is in the list", () => {
    expect([...SKILL_PACK_RUNTIMES].sort()).toEqual(
      Object.keys(SKILL_PACK_CONVERTERS).sort(),
    );
    expect(SKILL_PACK_RUNTIMES).toContain("den-claude");
  });

  it("den-claude's converter builds the same plugin folder as before", () => {
    const cache = tmp();
    const via = SKILL_PACK_CONVERTERS["den-claude"]!.convert(
      PACKS_DIR,
      cache,
      "pstack",
      pin,
      ["tdd", "why"],
    );
    expect(via).toBe(
      buildPluginDir(PACKS_DIR, cache, "pstack", pin, ["tdd", "why"]),
    );
  });

  it("a runtime with no converter gets no packs", () => {
    const got = agentSkillPacks({
      stateDir: tmp(),
      runtimeId: "no-such-runtime",
      install: ON,
      persona: undefined,
      agent: undefined,
      claudeConfigDir: tmp(),
      packsDir: PACKS_DIR,
    });
    expect(got.packs).toEqual([]);
  });

  it("codex's converter hands back the verified skills folder: one SKILL.md folder per chosen skill", () => {
    expect(SKILL_PACK_RUNTIMES).toContain("codex");
    const dir = SKILL_PACK_CONVERTERS.codex!.convert(
      PACKS_DIR,
      tmp(),
      "pstack",
      pin,
      ["tdd", "why"],
    );
    expect(fs.readdirSync(dir).sort()).toEqual(["tdd", "why"]);
    for (const name of ["tdd", "why"])
      expect(fs.existsSync(path.join(dir, name, "SKILL.md"))).toBe(true);
  });

  it("gemini's converter hands back the same verified skills folder", () => {
    expect(SKILL_PACK_RUNTIMES).toContain("gemini");
    const args = [PACKS_DIR, tmp(), "pstack", pin, ["tdd"]] as const;
    const dir = SKILL_PACK_CONVERTERS.gemini!.convert(...args);
    expect(fs.readdirSync(dir)).toEqual(["tdd"]);
    expect(dir).toBe(SKILL_PACK_CONVERTERS.codex!.convert(...args));
  });

  it("grok's converter builds the same verified plugin folder as den-claude's", () => {
    expect(SKILL_PACK_RUNTIMES).toContain("grok");
    const cache = tmp();
    const args = [PACKS_DIR, cache, "pstack", pin, ["tdd"]] as const;
    expect(SKILL_PACK_CONVERTERS.grok!.convert(...args)).toBe(
      SKILL_PACK_CONVERTERS["den-claude"]!.convert(...args),
    );
  });

  it("Hub skills reach den-claude, Codex, Gemini and Grok, which read them from a skills folder or a plugin folder", () => {
    expect([...HUB_SKILL_RUNTIMES].sort()).toEqual([
      "codex",
      "den-claude",
      "gemini",
      "grok",
    ]);
  });

  it.each(["constructor", "toString", "__proto__", "hasOwnProperty"])(
    "a runtime id named after an object member (%s) gets no packs",
    (runtimeId) => {
      const got = agentSkillPacks({
        stateDir: tmp(),
        runtimeId,
        install: ON,
        persona: undefined,
        agent: undefined,
        claudeConfigDir: tmp(),
        packsDir: PACKS_DIR,
      });
      expect(got.packs).toEqual([]);
    },
  );
});
