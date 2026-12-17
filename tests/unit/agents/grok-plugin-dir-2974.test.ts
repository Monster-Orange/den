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

const launch = (id: string, over: Record<string, unknown>) =>
  catalogRuntime(BUILTIN_CATALOG.find((e) => e.id === id)!).launch({
    bin: `/bin/${id}`,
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
      "/bin/grok",
      "--plugin-dir",
      "/cache/pstack@abc/key1",
      "--plugin-dir",
      "/cache/other@def/key2",
    ]);
    expect(out.env).toEqual({});
  });

  it("with no packs, launches as before", () => {
    expect(launch("grok", {}).argv).toEqual(["/bin/grok"]);
  });

  it("no other catalog runtime gets the flag", () => {
    const packs = [{ name: "pstack", dir: "/cache/pstack@abc/key1" }];
    for (const id of ["codex", "gemini"])
      expect(launch(id, { skillPacks: packs, env: {} }).argv).toEqual([
        `/bin/${id}`,
      ]);
  });
});
