import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "@jest/globals";
import { ownPluginsFor } from "../../../src/agents/skills-at-launch";

const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

function claudeDirWith(plugin: string): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-own-plugin-"));
  dirs.push(d);
  fs.mkdirSync(path.join(d, "plugins"), { recursive: true });
  fs.writeFileSync(
    path.join(d, "plugins", "installed_plugins.json"),
    JSON.stringify({ plugins: { [`${plugin}@market`]: [{}] } }),
  );
  return d;
}

describe("issue 2974: a Claude plugin only holds back Hub skills from a Claude runtime", () => {
  const cfg = claudeDirWith("acme");

  it("den-claude, and a launch with no runtime named, read the person's Claude plugins", () => {
    expect(ownPluginsFor("den-claude", cfg)).toEqual(["acme"]);
    expect(ownPluginsFor(undefined, cfg)).toEqual(["acme"]);
  });

  it.each(["codex", "gemini", "grok"])(
    "%s does not have that plugin, so none is held back",
    (id) => {
      expect(ownPluginsFor(id, cfg)).toEqual([]);
    },
  );
});
