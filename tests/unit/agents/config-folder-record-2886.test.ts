import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { readRecord } from "../../../src/shared/agents/records.js";
import { cleanupRigs, rig, type Rig } from "./helpers/rig.js";

afterEach(async () => {
  await cleanupRigs();
});

const agents = (r: Rig, ...args: string[]) =>
  cmdAgents(args, { ...r.deps, loginPath: async () => {} });

function persona(r: Rig, name: string): void {
  const packs = path.join(r.dir, "personas");
  fs.mkdirSync(packs, { recursive: true });
  fs.writeFileSync(
    path.join(packs, `${name}.md`),
    `---\nname: ${name}\n---\nYou work.\n`,
  );
  r.config.personaPacks = ["personas"];
}

describe("an agent's record keeps the Claude config folder it was started with (issue 2886)", () => {
  it("is the folder handed to its session", async () => {
    const r = await rig();
    persona(r, "scout");
    const cfg = path.join(r.dir, "other-claude");
    r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: cfg };
    expect(await agents(r, "start", "-w", "north", "--persona", "scout")).toBe(
      0,
    );
    expect(readRecord(r.stateDir, "scout")?.claudeConfigDir).toBe(cfg);
  });

  it("is empty when the session was given none", async () => {
    const r = await rig();
    persona(r, "scout");
    const env = { ...r.deps.env };
    delete env.CLAUDE_CONFIG_DIR;
    r.deps.env = env;
    expect(await agents(r, "start", "-w", "north", "--persona", "scout")).toBe(
      0,
    );
    expect(readRecord(r.stateDir, "scout")?.claudeConfigDir).toBe("");
  });
});
