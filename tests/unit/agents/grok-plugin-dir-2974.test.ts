import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "@jest/globals";
import { BUILTIN_CATALOG } from "../../../src/shared/agents/catalog";
import { catalogRuntime } from "../../../src/shared/agents/catalog-runtime";

const made: string[] = [];
const filesDir = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-grok-"));
  made.push(d);
  return d;
};
afterAll(() => {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true });
});

const fakeBin = (help: string, exit = 0) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-grok-bin-"));
  made.push(d);
  const bin = path.join(d, "grok");
  fs.writeFileSync(
    bin,
    `#!/bin/sh\ncat <<'EOF'\n${help}\nEOF\nexit ${exit}\n`,
    { mode: 0o755 },
  );
  return bin;
};
const WITH_FLAG = fakeBin(
  "Usage: grok [options]\n  --plugin-dir <dir>  Load a plugin from a folder\n  --model <m>  Model",
);
const WITHOUT_FLAG = fakeBin("Usage: grok [options]\n  --model <m>  Model");
const BROKEN_HELP = fakeBin("boom", 1);
const FAILING_BUT_LISTS = fakeBin(
  "Usage: grok\n  --plugin-dir <dir>  Load a plugin",
  1,
);
const LOOKALIKE_ONLY = fakeBin(
  "Usage: grok\n  --plugin-directory <dir>  Something else",
);

const launch = (id: string, over: Record<string, unknown>) =>
  catalogRuntime(BUILTIN_CATALOG.find((e) => e.id === id)!).launch({
    bin: id === "grok" ? WITH_FLAG : `/bin/${id}`,
    persona: {} as never,
    workspace: { name: "w", dir: "/w" },
    agentId: "a1",
    worktree: "/w",
    mcp: {} as never,
    filesDir: filesDir(),
    env: {},
    ...over,
  } as never);

describe("issue 2974: Grok takes Den's pack folders as --plugin-dir", () => {
  it("passes one --plugin-dir per pack, and sets no home", () => {
    const out = launch("grok", {
      skillPacks: [
        { name: "pstack", dir: "/cache/pstack@abc/key1" },
        { name: "other", dir: "/cache/other@def/key2" },
      ],
    });
    expect(out.argv).toEqual([
      WITH_FLAG,
      "--plugin-dir",
      "/cache/pstack@abc/key1",
      "--plugin-dir",
      "/cache/other@def/key2",
    ]);
    expect(out.env).toEqual({});
  });

  it("with no packs, launches as before", () => {
    expect(launch("grok", {}).argv).toEqual([WITH_FLAG]);
  });

  it("no other catalog runtime gets the flag", () => {
    const packs = [{ name: "pstack", dir: "/cache/pstack@abc/key1" }];
    for (const id of ["codex", "gemini"])
      expect(launch(id, { skillPacks: packs, env: {} }).argv).toEqual([
        `/bin/${id}`,
      ]);
  });
});

describe("issue 2974: Grok gets --plugin-dir only when its own --help lists it", () => {
  const packs = [{ name: "pstack", dir: "/cache/pstack@abc/key1" }];

  it("a Grok whose --help lists the flag gets it, with no warning about it", () => {
    const out = launch("grok", { bin: WITH_FLAG, skillPacks: packs });
    expect(out.argv).toContain("--plugin-dir");
    expect(out.warnings?.some((w) => w.includes("--plugin-dir"))).toBe(false);
  });

  it("a Grok whose --help does not list it starts as [bin], and the warning names the flag", () => {
    const out = launch("grok", { bin: WITHOUT_FLAG, skillPacks: packs });
    expect(out.argv).toEqual([WITHOUT_FLAG]);
    expect(out.warnings?.some((w) => w.includes("--plugin-dir"))).toBe(true);
  });

  it("a Grok whose --help fails, or is not there, starts as [bin] with the warning", () => {
    for (const bin of [BROKEN_HELP, "/nowhere/grok"]) {
      const out = launch("grok", { bin, skillPacks: packs });
      expect(out.argv).toEqual([bin]);
      expect(out.warnings?.some((w) => w.includes("--plugin-dir"))).toBe(true);
    }
  });

  it("with no packs it never runs --help and never warns", () => {
    const out = launch("grok", { bin: WITHOUT_FLAG });
    expect(out.argv).toEqual([WITHOUT_FLAG]);
    expect(out.warnings?.some((w) => w.includes("--plugin-dir"))).toBe(false);
  });
});

describe("issue 2974: the --help probe is strict", () => {
  const packs = [{ name: "pstack", dir: "/cache/pstack@abc/key1" }];

  it("a --help that exits non-zero is not trusted, even if it prints the flag", () => {
    const out = launch("grok", { bin: FAILING_BUT_LISTS, skillPacks: packs });
    expect(out.argv).toEqual([FAILING_BUT_LISTS]);
    expect(out.warnings?.some((w) => w.includes("--plugin-dir"))).toBe(true);
  });

  it("a help that lists only --plugin-directory does not count as --plugin-dir", () => {
    const out = launch("grok", { bin: LOOKALIKE_ONLY, skillPacks: packs });
    expect(out.argv).toEqual([LOOKALIKE_ONLY]);
    expect(out.warnings?.some((w) => w.includes("--plugin-dir"))).toBe(true);
  });

  it("Codex and Gemini with packs get no --plugin-dir and no plugin warning", () => {
    for (const id of ["codex", "gemini"]) {
      const out = launch(id, { skillPacks: packs, env: {} });
      expect(out.argv).not.toContain("--plugin-dir");
      expect(out.warnings?.some((w) => w.includes("--plugin-dir"))).toBe(false);
    }
  });
});

describe("issue 2974: Hub skills reach Grok as plugin folders", () => {
  const packs = [{ name: "pstack", dir: "/cache/pstack@abc/key1" }];
  const hub = {
    plugins: [{ name: "hub-a", dir: "/hub/plugins/hub-a" }],
    withheld: [],
  };

  it("a pack and a Hub plugin: one --plugin-dir each, packs first", () => {
    const out = launch("grok", {
      bin: WITH_FLAG,
      skillPacks: packs,
      hubSkills: hub,
    });
    expect(out.argv).toEqual([
      WITH_FLAG,
      "--plugin-dir",
      "/cache/pstack@abc/key1",
      "--plugin-dir",
      "/hub/plugins/hub-a",
    ]);
  });

  it("Hub skills alone are enough", () => {
    const out = launch("grok", { bin: WITH_FLAG, hubSkills: hub });
    expect(out.argv).toEqual([WITH_FLAG, "--plugin-dir", "/hub/plugins/hub-a"]);
  });

  it("when this Grok does not list the flag, Hub skills are not passed either, with the warning", () => {
    const out = launch("grok", { bin: WITHOUT_FLAG, hubSkills: hub });
    expect(out.argv).toEqual([WITHOUT_FLAG]);
    expect(out.warnings?.some((w) => w.includes("--plugin-dir"))).toBe(true);
  });

  it("a held-back Hub skill is named by id", () => {
    const out = launch("grok", {
      bin: WITH_FLAG,
      hubSkills: { plugins: [], withheld: [{ id: "acme:risky", why: "code" }] },
    });
    expect(out.warnings?.some((w) => w.includes("acme:risky"))).toBe(true);
  });

  it("packs, Hub skills and a Grok without the flag: one warning about the flag, held-back ones by id", () => {
    const out = launch("grok", {
      bin: WITHOUT_FLAG,
      skillPacks: packs,
      hubSkills: {
        plugins: hub.plugins,
        withheld: [{ id: "acme:risky", why: "code" }],
      },
    });
    expect(out.warnings?.filter((w) => w.includes("--plugin-dir")).length).toBe(
      1,
    );
    expect(out.warnings?.filter((w) => w.includes("acme:risky")).length).toBe(
      1,
    );
  });
});
