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
