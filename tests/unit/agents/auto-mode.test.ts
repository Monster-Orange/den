import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import * as os from "os";
import {
  clearPermissionModesCache,
  parseModes,
  permissionModesOf,
} from "../../../src/shared/agents/den-claude.js";
import { clearVersionCache } from "../../../src/shared/agents/runtime-search.js";
import { ACTOR_TOKEN_ENV } from "../../../src/sign-in/actor-token.js";
import {
  CLAUDE_SHIM,
  cleanupRigs,
  rig,
  settle,
  type Rig,
} from "./helpers/rig.js";

afterEach(async () => {
  clearPermissionModesCache();
  clearVersionCache();
  await cleanupRigs();
});

const agents = (r: Rig, ...args: string[]) =>
  cmdAgents(args, { ...r.deps, loginPath: async () => {} });
const modeOf = (args: string[]) => args[args.indexOf("--permission-mode") + 1];
const record = (r: Rig, id: string) =>
  JSON.parse(
    fs.readFileSync(path.join(r.stateDir, "agents", `${id}.json`), "utf-8"),
  ) as Record<string, unknown>;

function persona(r: Rig, name: string, extra: string): void {
  const packs = path.join(r.dir, "personas");
  fs.mkdirSync(packs, { recursive: true });
  fs.writeFileSync(
    path.join(packs, `${name}.md`),
    `---\nname: ${name}\n${extra}---\nYou plan.\n`,
  );
  r.config.personaPacks = ["personas"];
}

function claudeTakes(r: Rig, modes: string[] | null): void {
  fs.writeFileSync(r.claude, CLAUDE_SHIM(r.ran, "9.9.9", modes), {
    mode: 0o755,
  });
  clearPermissionModesCache();
}

const OLD_MODES = ["acceptEdits", "bypassPermissions", "default", "plan"];

describe("parseModes", () => {
  it("reads --permission-mode's choices, and only its own", () => {
    expect(
      parseModes(
        [
          "Options:",
          '  --model <model>   (choices: "opus", "sonnet")',
          "  --permission-mode <mode>   Permission mode to use for the session",
          '                             (choices: "acceptEdits", "auto",',
          '                             "bypassPermissions", "plan")',
          '  --output-format <f>   (choices: "text", "json")',
        ].join("\n"),
      ),
    ).toEqual(["acceptEdits", "auto", "bypassPermissions", "plan"]);
    expect(
      parseModes(
        '  --permission-mode <mode>  the mode\n  --x <f>  (choices: "a", "b")',
      ),
    ).toBe(null);
    expect(parseModes("Usage: claude [options]")).toBe(null);
  });
});

describe("issue 1592: the modes a Claude Code takes, kept per file", () => {
  it("a binary rewritten in one tick, at the same size, is asked again", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-modes-"));
    try {
      const bin = path.join(dir, "claude");
      const ran = path.join(dir, "ran");
      const stamp = new Date(Date.now() - 60 * 60_000);
      const put = (modes: string[]) => {
        fs.writeFileSync(bin, CLAUDE_SHIM(ran, "9.9.9", modes), {
          mode: 0o755,
        });
        fs.utimesSync(bin, stamp, stamp);
      };
      put(["acceptEdits", "plan"]);
      expect(permissionModesOf(bin)).toEqual(["acceptEdits", "plan"]);
      put(["acceptEdits", "auto"]);
      expect(permissionModesOf(bin)).toEqual(["acceptEdits", "auto"]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("den#48: auto mode", () => {
  it("a persona's permission_mode: auto starts it with --permission-mode auto, tagged auto", async () => {
    const r = await rig();
    persona(r, "peer", "permission_mode: auto\n");
    expect(await agents(r, "start", "-w", "north", "--persona", "peer")).toBe(
      0,
    );
    expect(modeOf(r.made[0].args)).toBe("auto");
  });

  it("the workspace's mode is over the persona's, for a start that names none; other workspaces keep the persona's", async () => {
    const r = await rig();
    persona(r, "careful", "permission_mode: ask\n");
    r.wsPermission.north = "auto";
    expect(
      await agents(r, "start", "-w", "north", "--persona", "careful"),
    ).toBe(0);
    expect(modeOf(r.made[0].args)).toBe("auto");
    const rec = record(r, "careful");
    expect(rec.permission).toBe("auto");
    expect(rec.overrides ?? []).not.toContain("permission");
    expect(
      await agents(r, "start", "-w", "south", "--persona", "careful"),
    ).toBe(0);
    expect(modeOf(r.made[1].args)).toBe("default");
  });

  it("a bad workspace mode is refused, naming its key: never quietly ask", async () => {
    const r = await rig();
    r.wsPermission.north = "yolo";
    expect(
      await agents(r, "start", "-w", "north", "--persona", "planner"),
    ).not.toBe(0);
    expect(r.err.join("\n")).toContain("workspaces.north.agents.permission");
    expect(r.made).toHaveLength(0);
  });

  it("a Claude Code whose --help doesn't list auto: the start is refused, naming the modes it takes", async () => {
    const r = await rig();
    claudeTakes(r, OLD_MODES);
    persona(r, "peer", "permission_mode: auto\n");
    expect(
      await agents(r, "start", "-w", "north", "--persona", "peer"),
    ).not.toBe(0);
    const err = r.err.join("\n");
    expect(err).toContain("has no auto permission mode");
    expect(err).toContain(OLD_MODES.join(", "));
    expect(err).toContain("Update Claude Code");
    expect(r.made).toHaveLength(0);
    expect(
      await agents(r, "start", "-w", "north", "--persona", "planner"),
    ).toBe(0);
  });

  it("…and its resume too, after Claude Code went back to a version without auto", async () => {
    const r = await rig();
    const cc = path.join(r.dir, "cc");
    r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: cc };
    persona(r, "peer", "permission_mode: auto\n");
    expect(await agents(r, "start", "-w", "north", "--persona", "peer")).toBe(
      0,
    );
    const token = String(record(r, "peer").resumeToken);
    fs.mkdirSync(path.join(cc, "projects", "w"), { recursive: true });
    fs.writeFileSync(path.join(cc, "projects", "w", `${token}.jsonl`), "{}\n");
    r.made[0].exit(0);
    await settle();
    claudeTakes(r, OLD_MODES);
    r.err.length = 0;
    expect(await agents(r, "resume", "peer")).not.toBe(0);
    expect(r.err.join("\n")).toContain("has no auto permission mode");
    expect(r.made).toHaveLength(1);
    claudeTakes(r, ["auto", "plan"]);
    expect(await agents(r, "resume", "peer")).toBe(0);
    expect(r.made[1].args).toContain("--resume");
    expect(modeOf(r.made[1].args)).toBe("auto");
  });

  it("where the modes can't be read, it starts, with a warning", async () => {
    const r = await rig();
    claudeTakes(r, null);
    persona(r, "peer", "permission_mode: auto\n");
    expect(await agents(r, "start", "-w", "north", "--persona", "peer")).toBe(
      0,
    );
    expect(modeOf(r.made[0].args)).toBe("auto");
    expect([...r.out, ...r.err].join("\n")).toContain(
      "couldn't read the permission modes",
    );
  });
});

describe("den#48: agents permission", () => {
  it("shows, sets and clears the workspace's mode", async () => {
    const r = await rig();
    expect(await agents(r, "permission", "-w", "north")).toBe(0);
    expect(r.out.at(-1)).toContain("no default");
    expect(await agents(r, "permission", "-w", "north", "auto")).toBe(0);
    expect(r.wsPermission.north).toBe("auto");
    expect(r.out.at(-1)).toContain("agents now start in auto");
    expect(await agents(r, "permission", "-w", "north")).toBe(0);
    expect(r.out.at(-1)).toContain("agents start in auto");
    expect(await agents(r, "permission", "-w", "north", "--clear")).toBe(0);
    expect(r.wsPermission.north).toBeUndefined();
  });

  it("one agent's: shows where it comes from; a person sets it, and it stays; --clear follows the project again", async () => {
    const r = await rig();
    persona(r, "careful", "permission_mode: ask\n");
    expect(
      await agents(r, "start", "-w", "north", "--persona", "careful"),
    ).toBe(0);
    expect(await agents(r, "permission", "careful")).toBe(0);
    expect(r.out.at(-1)).toContain(
      "careful: follows its persona's mode (ask when it last started)",
    );
    r.wsPermission.north = "auto";
    expect(await agents(r, "permission", "careful")).toBe(0);
    expect(r.out.at(-1)).toContain("careful: follows its project's mode, auto");
    const env = r.deps.env;
    r.deps.env = { ...env, [ACTOR_TOKEN_ENV]: "x" };
    expect(await agents(r, "permission", "careful", "all")).not.toBe(0);
    expect(record(r, "careful").overrides ?? []).not.toContain("permission");
    r.deps.env = env;
    expect(await agents(r, "permission", "careful", "edits")).toBe(0);
    expect(record(r, "careful")).toMatchObject({ permission: "edits" });
    expect(record(r, "careful").overrides).toContain("permission");
    expect(await agents(r, "permission", "careful")).toBe(0);
    expect(r.out.at(-1)).toContain("careful: edits, chosen for it");
    expect(await agents(r, "stop", "careful")).toBe(0);
    r.made[0].exit(0);
    await settle();
    expect(await agents(r, "resume", "careful")).toBe(0);
    expect(modeOf(r.made.at(-1)!.args)).toBe("acceptEdits");
    expect(await agents(r, "permission", "careful", "--clear")).toBe(0);
    expect(record(r, "careful").overrides ?? []).not.toContain("permission");
    expect(await agents(r, "stop", "careful")).toBe(0);
    r.made.at(-1)!.exit(0);
    await settle();
    expect(await agents(r, "resume", "careful")).toBe(0);
    expect(modeOf(r.made.at(-1)!.args)).toBe("auto");
    expect(await agents(r, "permission", "nobody", "auto")).not.toBe(0);
  });

  it("<id> with -w: an agent may ask which mode it runs in; a change says permission mode, never rotation", async () => {
    const r = await rig();
    persona(r, "careful", "permission_mode: ask\n");
    expect(
      await agents(r, "start", "-w", "north", "--persona", "careful"),
    ).toBe(0);
    r.wsPermission.north = "auto";
    const env = r.deps.env;
    r.deps.env = { ...env, [ACTOR_TOKEN_ENV]: "x" };
    expect(await agents(r, "permission", "careful", "-w", "north")).toBe(0);
    expect(r.out.at(-1)).toContain("careful: follows its project's mode, auto");
    expect(await agents(r, "permission", "careful")).toBe(0);
    expect(await agents(r, "permission", "-w", "north")).toBe(0);
    expect(await agents(r, "permission", "careful", "edits")).not.toBe(0);
    expect(
      await agents(r, "permission", "careful", "edits", "-w", "north"),
    ).not.toBe(0);
    expect(await agents(r, "permission", "-w", "north", "ask")).not.toBe(0);
    const errs = r.err.join("\n");
    expect(errs).toContain(
      "only a person can change an agent's permission mode",
    );
    expect(errs).toContain(
      "only a person can change a project's permission mode",
    );
    expect(errs).not.toContain("rotation");
    expect(record(r, "careful").overrides ?? []).not.toContain("permission");
    expect(r.wsPermission.north).toBe("auto");
    r.deps.env = env;
    expect(await agents(r, "permission", "careful", "-w", "south")).not.toBe(0);
    expect(r.err.join("\n")).toContain(
      "careful is in project north, not south",
    );
  });

  it("refuses a mode Den doesn't have, a missing workspace, and an agent's session", async () => {
    const r = await rig();
    expect(await agents(r, "permission", "-w", "north", "yolo")).not.toBe(0);
    expect(r.err.join("\n")).toContain("ask, edits, auto, all");
    expect(await agents(r, "permission", "auto")).not.toBe(0);
    expect(await agents(r, "permission", "-w", "nowhere", "auto")).not.toBe(0);
    r.deps.env = { ...r.deps.env, [ACTOR_TOKEN_ENV]: "x" };
    expect(await agents(r, "permission", "-w", "north", "auto")).not.toBe(0);
    expect(r.wsPermission.north).toBeUndefined();
  });
});

describe("den#48: agents doctor", () => {
  it("says what each mode means, that this Claude Code takes auto, and the workspace's mode", async () => {
    const r = await rig();
    r.wsPermission.north = "auto";
    await agents(r, "doctor", "-w", "north");
    const at = r.out.indexOf("permission modes (den-claude)");
    expect(at).toBeGreaterThan(-1);
    const block = r.out.slice(at, at + 6).join("\n");
    expect(block).toMatch(
      / auto\s+Claude Code's own check runs routine actions and blocks risky ones, without asking {2}✓ this Claude Code takes it/,
    );
    expect(block).toContain("north: agents start in auto");
    r.out.length = 0;
    await agents(r, "doctor", "-w", "north", "--json");
    expect(
      (JSON.parse(r.out.join("\n")) as { permissionModes: unknown })
        .permissionModes,
    ).toEqual({ auto: true, workspace: "auto" });
  });

  it("a Claude Code without auto: says to update it", async () => {
    const r = await rig();
    claudeTakes(r, OLD_MODES);
    await agents(r, "doctor");
    expect(r.out.join("\n")).toContain(
      "✗ this Claude Code (9.9.9) doesn't: update it to use auto",
    );
  });
});
