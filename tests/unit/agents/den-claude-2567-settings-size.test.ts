import { describe, expect, it } from "@jest/globals";
import * as os from "os";
import * as path from "path";
import type { Persona } from "../../../src/shared/agents/personas.js";
import {
  getRuntime,
  type LaunchInput,
} from "../../../src/shared/agents/runtimes.js";
import {
  BASH_READERS,
  SIGN_IN_DENY_RULES,
  STATE_CREDENTIAL_DIRS,
  STATE_CREDENTIAL_FILES,
  stateDirDenyRules,
} from "../../../src/shared/agents/den-claude.js";
import { denied, readDenied } from "./helpers/claude-rules.js";

const persona: Persona = {
  id: "planner",
  role: "Writes stories.",
  description: "Writes stories.",
  category: "engineering",
  allowedCommands: [],
  origin: "builtin",
  prompt: "You plan the work.",
  standing: true,
  tools: [],
  context: [],
  source: "/pack/planner.md",
};

const HOME = "/home/someone";

function input(over: Partial<LaunchInput> = {}): LaunchInput {
  return {
    persona,
    workspace: { name: "north", dir: "/w/north" },
    agentId: "planner",
    worktree: "/w/north",
    mcp: {
      name: "acme",
      command: ["/dist/bin/acme", "mcp"],
      env: { PATH: "/usr/bin:/bin", HOME },
      scope: "north",
    },
    filesDir: path.join(os.tmpdir(), "den-2567-files"),
    stateDir: `${HOME}/.acme`,
    bin: "/bin/echo",
    env: { HOME },
    ...over,
  };
}

function settings(inp: LaunchInput): { text: string; deny: string[] } {
  const out = getRuntime("den-claude")!.launch(inp);
  const [, text] = Object.entries(out.files ?? {}).find(
    ([k]) => k.endsWith(".json") && k.includes("settings"),
  )!;
  const v = JSON.parse(text) as { permissions: { deny: string[] } };
  return { text, deny: v.permissions.deny };
}

const others = (n: number): string[] =>
  Array.from({ length: n }, (_, i) => `${HOME}/Library/den-bed-${i}/state`);

const probes = (dir: string): { cmds: string[]; reads: string[] } => {
  const targets = [
    "web.secret",
    "sessions/abc.json",
    "fixture-person.key",
    "web-sessions.lock",
    "audit.jsonl",
    ...STATE_CREDENTIAL_FILES,
    ...STATE_CREDENTIAL_DIRS.map((d) => `${d}/x`),
  ].map((t) => path.join(dir, t));
  const spell = (p: string): string[] => [
    p,
    p.replace(`${HOME}/`, "~/"),
    p.replace(`${HOME}/`, "$HOME/"),
    p.replace(`${HOME}/`, "${HOME}/"),
  ];
  const cmds = targets.flatMap((t) =>
    spell(t).flatMap((s) => [
      `cat ${s}`,
      ...BASH_READERS.map((r) => `${r} ${s}`),
      `echo hi && cat ${s}`,
    ]),
  );
  return { cmds, reads: targets };
};

describe("issue 2567: the settings file does not grow with the install count", () => {
  it("300 live other installs keep the file far below the 2 MiB limit", () => {
    const { text } = settings(input({ otherStateDirs: others(300) }));
    expect(Buffer.byteLength(text)).toBeLessThan(700 * 1024);
  });

  it("the size grows by under 3 KiB per install", () => {
    const a = Buffer.byteLength(
      settings(input({ otherStateDirs: others(10) })).text,
    );
    const b = Buffer.byteLength(
      settings(input({ otherStateDirs: others(110) })).text,
    );
    expect((b - a) / 100).toBeLessThan(3 * 1024);
  });

  it("every one of 300 installs still has its secrets refused", () => {
    const dirs = others(300);
    const { deny } = settings(input({ otherStateDirs: dirs }));
    const miss: string[] = [];
    for (const d of [dirs[0], dirs[150], dirs[299]]) {
      const p = probes(d);
      for (const c of p.cmds) if (!denied(deny, c)) miss.push(c);
      for (const f of p.reads) if (!readDenied(deny, f)) miss.push(`Read ${f}`);
    }
    for (const d of dirs) {
      const f = path.join(d, "web.secret");
      if (!denied(deny, `cat ${f}`)) miss.push(`cat ${f}`);
      if (!readDenied(deny, f)) miss.push(`Read ${f}`);
    }
    expect(miss).toEqual([]);
  });

  it("the compact form refuses everything the full per-install rules refused", () => {
    const d = others(1)[0];
    const { deny } = settings(input({ otherStateDirs: [d] }));
    const bash = stateDirDenyRules(d, HOME).filter(
      (r) => r.startsWith("Bash(") && !SIGN_IN_DENY_RULES.includes(r),
    );
    const reads = stateDirDenyRules(d, HOME).filter((r) =>
      r.startsWith("Read(/"),
    );
    const missBash = bash
      .map((r) => r.slice(5, -1).replace(/:\*$/, " x").replace(/\*/g, "x"))
      .filter((c) => !denied(deny, c));
    expect(missBash).toEqual([]);
    const missRead = reads
      .map((r) =>
        r
          .slice("Read(/".length, -1)
          .replace(/\/\*\*$/, "/a/b")
          .replace(/\*/g, "x"),
      )
      .filter((f) => !readDenied(deny, f));
    expect(missRead).toEqual([]);
  });

  it("the same install given twice adds no rules", () => {
    const d = others(1);
    const one = settings(input({ otherStateDirs: d })).deny;
    const two = settings(input({ otherStateDirs: [...d, ...d] })).deny;
    expect(two).toEqual(one);
    expect(new Set(one).size).toBe(one.length);
  });

  it("another install's folder is refused to Edit as well", () => {
    const d = others(1)[0];
    const { deny } = settings(input({ otherStateDirs: [d] }));
    const edits = deny
      .filter((r) => r.startsWith("Edit(/") && r.endsWith("/**)"))
      .map((r) => r.slice("Edit(/".length, -"/**)".length));
    expect(edits.some((e) => `${d}/web.secret`.startsWith(e + "/"))).toBe(true);
  });

  it("an install folder that holds the agent's own folders keeps the exact rules, not a blanket", () => {
    const wide = `${HOME}/Library/den-wide`;
    const work = `${wide}/work`;
    const { deny } = settings(
      input({
        otherStateDirs: [wide],
        worktree: work,
        filesDir: `${wide}/files`,
        workspace: { name: "north", dir: work },
      }),
    );
    expect(denied(deny, `cat ${work}/README.md`)).toBe(false);
    expect(readDenied(deny, `${work}/README.md`)).toBe(false);
    expect(readDenied(deny, `${wide}/web.secret`)).toBe(true);
    expect(denied(deny, `cat ${wide}/web.secret`)).toBe(true);
  });
});
