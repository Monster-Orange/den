import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { sharedInstructions } from "../../../src/shared/agents/guardrails.js";
import {
  rolePrompt,
  type Persona,
} from "../../../src/shared/agents/personas.js";
import {
  getRuntime,
  type LaunchInput,
} from "../../../src/shared/agents/runtimes.js";

const tmps: string[] = [];
afterEach(() => {
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

function tmp(): string {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-art-")));
  tmps.push(d);
  return d;
}

function claudeOnPath(): NodeJS.ProcessEnv {
  const bin = path.join(tmp(), "bin");
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, "claude"), "#!/bin/sh\nexit 1\n", {
    mode: 0o755,
  });
  return { PATH: `${bin}:/usr/bin:/bin` };
}

const persona = (over: Pick<Persona, "guardrails"> = {}): Persona => ({
  id: "planner",
  role: "Writes stories.",
  description: "Writes stories.",
  category: "planning",
  allowedCommands: [],
  origin: "builtin",
  prompt: "You plan the work.",
  standing: true,
  tools: [],
  context: [],
  source: "/pack/planner.md",
  ...over,
});

function input(over: Partial<LaunchInput> = {}): LaunchInput {
  return {
    persona: persona(),
    workspace: { name: "north", dir: "/w/north" },
    agentId: "planner",
    worktree: "/w/north",
    mcp: {
      name: "acme",
      command: ["/dist/bin/acme", "mcp"],
      env: { PATH: "/usr/bin:/bin" },
      scope: "north",
    },
    filesDir: path.join(tmp(), "agent-files", "planner"),
    env: claudeOnPath(),
    ...over,
  };
}

function launched(inp: LaunchInput): { deny: unknown; prompt: string } {
  const out = getRuntime("den-claude")!.launch(inp);
  const at = out.argv.indexOf("--settings");
  expect(at).toBeGreaterThan(-1);
  const st = JSON.parse(out.files![out.argv[at + 1]!]!) as {
    permissions?: { deny?: unknown };
  };
  return {
    deny: st.permissions?.deny,
    prompt: out.argv[out.argv.indexOf("--append-system-prompt") + 1]!,
  };
}

const HUB_RULE = /Den Hub/;
const NO_ARTIFACTS = /Never publish a Claude Artifact/;

describe("agents never publish Claude Artifacts", () => {
  it("a freshly started Claude agent's settings deny the Artifact tool", () => {
    expect(launched(input()).deny).toContain("Artifact");
  });

  it("the deny is written even when no other rule needs a settings file", () => {
    expect(launched(input({ claudeAiConnectors: true })).deny).toContain(
      "Artifact",
    );
  });

  it("the deny sits beside Den's other deny rules", () => {
    const deny = launched(input({ stateDir: "/home/someone/.acme" }))
      .deny as string[];
    expect(deny).toContain("Artifact");
    expect(deny.length).toBeGreaterThan(1);
  });

  it("the shared instructions send work products to Den Hub, with or without a hand-back", () => {
    for (const text of [
      sharedInstructions(),
      sharedInstructions(undefined, { handback: false }),
    ]) {
      expect(text).toMatch(HUB_RULE);
      expect(text).toMatch(NO_ARTIFACTS);
    }
  });

  it("every agent's role prompt carries the rule, even a persona without shared instructions", () => {
    for (const p of [
      persona(),
      persona({ guardrails: { hooks: false, instructions: true } }),
    ]) {
      const text = rolePrompt(p, "planner", "north", "acme");
      expect(text).toMatch(HUB_RULE);
      expect(text).toMatch(NO_ARTIFACTS);
    }
  });

  it("a launched Claude agent's system prompt carries the rule", () => {
    const { prompt } = launched(input());
    expect(prompt).toMatch(HUB_RULE);
    expect(prompt).toMatch(NO_ARTIFACTS);
  });
});
