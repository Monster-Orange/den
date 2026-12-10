import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { cleanupRigs, rig, type Rig } from "../agents/helpers/rig.js";
import {
  opTokenView,
  removeOpToken,
  saveOpToken,
  type OpTokenFileDeps,
} from "../../../src/secrets/op-token-file.js";
import { agentOpAccess, agentOpEnv } from "../../../src/secrets/agent-op.js";
import { opAccessCheck } from "../../../src/doctor/doctor-op-access.js";
import { sharedInstructions } from "../../../src/shared/agents/guardrails.js";
import type { UserConfig } from "../../../src/shared/den-config.js";

const TOKEN = "fake-ops-token-2472-aaaaaaaaaaaaaaaa";
const tmps: string[] = [];

afterEach(async () => {
  await cleanupRigs();
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

function files(initial: UserConfig = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-op-2472-"));
  tmps.push(dir);
  let user = initial;
  const deps: OpTokenFileDeps = {
    stateDir: path.join(dir, "state"),
    readUser: () => structuredClone(user),
    writeUser: (u) => {
      user = u;
    },
  };
  const source = () => user.secrets?.onepassword?.token ?? undefined;
  return { dir, deps, source, user: () => user };
}

function fakeOp(dir: string) {
  const bin = path.join(dir, "opbin");
  fs.mkdirSync(bin, { recursive: true });
  const ran = path.join(dir, "op-ran");
  fs.writeFileSync(
    path.join(bin, "op"),
    `#!/bin/sh\necho "$*" >> "${ran}"\n[ "$OP_SERVICE_ACCOUNT_TOKEN" = "${TOKEN}" ] && exit 0\nexit 1\n`,
    { mode: 0o755 },
  );
  return { env: { PATH: `${bin}:/usr/bin:/bin` }, ran };
}

describe("issue 2472: saving the 1Password token", () => {
  it("writes a 0600 file and points secrets.onepassword.token at it", () => {
    const f = files({ secrets: { onepassword: { account: "acct" } } });
    saveOpToken(TOKEN, f.deps);
    const src = f.source()!;
    expect(src.startsWith("file:")).toBe(true);
    const file = src.slice("file:".length);
    expect(file.startsWith(f.deps.stateDir)).toBe(true);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(fs.readFileSync(file, "utf-8").trim()).toBe(TOKEN);
    expect(f.user().secrets?.onepassword?.account).toBe("acct");
    expect(JSON.stringify(f.user())).not.toContain(TOKEN);
    expect(opTokenView(f.source(), f.deps.stateDir)).toEqual({
      set: true,
      saved: true,
    });
  });

  it("remove deletes the saved file and the setting", () => {
    const f = files();
    saveOpToken(TOKEN, f.deps);
    const file = f.source()!.slice("file:".length);
    expect(removeOpToken(f.deps)).toBe(true);
    expect(fs.existsSync(file)).toBe(false);
    expect(f.source()).toBeUndefined();
  });

  it("remove leaves a keychain: source as it is", () => {
    const f = files({ secrets: { onepassword: { token: "keychain:x" } } });
    expect(removeOpToken(f.deps)).toBe(false);
    expect(f.source()).toBe("keychain:x");
    expect(opTokenView(f.source(), f.deps.stateDir)).toEqual({
      set: true,
      saved: false,
    });
  });
});

function planner(r: Rig) {
  const packs = path.join(r.dir, "personas");
  fs.mkdirSync(packs, { recursive: true });
  fs.writeFileSync(
    path.join(packs, "planner.md"),
    "---\nname: planner\n---\nYou plan.\n",
  );
  r.config.personaPacks = ["personas"];
}

async function startPlanner(source: () => string | undefined) {
  const r = await rig();
  planner(r);
  const config = r.deps.userConfigFile!();
  fs.mkdirSync(path.dirname(config), { recursive: true });
  const token = source();
  fs.writeFileSync(
    config,
    JSON.stringify({ secrets: { onepassword: token ? { token } : {} } }),
  );
  r.deps.env = {
    ...r.deps.env,
    OP_SERVICE_ACCOUNT_TOKEN: "caller-own-value",
  };
  expect(
    await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps),
  ).toBe(0);
  const p = r.made[0]!;
  return { r, p, env: p.opts.env as Record<string, string> };
}

describe("issue 2472: agents get the token", () => {
  it("an agent started after saving has it, and it is in no argv, record or output", async () => {
    const f = files();
    saveOpToken(TOKEN, f.deps);
    const { r, p, env } = await startPlanner(f.source);
    expect(env.OP_SERVICE_ACCOUNT_TOKEN).toBe(TOKEN);
    expect(JSON.stringify([p.file, p.args])).not.toContain(TOKEN);
    expect(
      fs.readFileSync(path.join(r.stateDir, "agents", "planner.json"), "utf-8"),
    ).not.toContain(TOKEN);
    expect([...r.out, ...r.err].join("\n")).not.toContain(TOKEN);
  });

  it("the shell hold script of that agent keeps the variable", async () => {
    const f = files();
    saveOpToken(TOKEN, f.deps);
    const { r } = await startPlanner(f.source);
    const found = (fs.readdirSync(r.stateDir, { recursive: true }) as string[])
      .filter((n) => n.endsWith("env-hold.sh"))
      .map((n) => fs.readFileSync(path.join(r.stateDir, n), "utf-8"));
    expect(found.length).toBeGreaterThan(0);
    for (const s of found) {
      expect(s).toMatch(/^ {4}(\S+\|)?OP_SERVICE_ACCOUNT_TOKEN(\|\S+)?\) ;;$/m);
      expect(s).not.toContain(TOKEN);
    }
  });

  it("with no source an agent starts without the variable", async () => {
    const f = files();
    const { env } = await startPlanner(f.source);
    expect(env.OP_SERVICE_ACCOUNT_TOKEN).toBeUndefined();
  });

  it("an env: source is read under its own name", async () => {
    expect(await agentOpEnv("env:MY_OP", { MY_OP: TOKEN })).toEqual({
      OP_SERVICE_ACCOUNT_TOKEN: TOKEN,
    });
    expect(await agentOpEnv("env:MY_OP", {})).toEqual({});
    expect(
      await agentOpEnv(undefined, { OP_SERVICE_ACCOUNT_TOKEN: "x" }),
    ).toEqual({});
  });
});

describe("issue 2472: doctor", () => {
  it("yes when op whoami exits 0 under the agent's environment", async () => {
    const f = files();
    saveOpToken(TOKEN, f.deps);
    const op = fakeOp(f.dir);
    expect(await agentOpAccess({ source: f.source(), env: op.env })).toBe(true);
    expect(fs.readFileSync(op.ran, "utf-8").trim()).toBe("whoami");
  });

  it("no when op whoami fails", async () => {
    const f = files();
    saveOpToken("fake-wrong-token", f.deps);
    const op = fakeOp(f.dir);
    expect(await agentOpAccess({ source: f.source(), env: op.env })).toBe(
      false,
    );
  });

  it("no with no source, even if the caller holds a token", async () => {
    const f = files();
    const op = fakeOp(f.dir);
    expect(
      await agentOpAccess({
        source: undefined,
        env: { ...op.env, OP_SERVICE_ACCOUNT_TOKEN: TOKEN },
      }),
    ).toBe(false);
    expect(fs.existsSync(op.ran)).toBe(false);
  });

  it("the row carries an id, a code and the settings link", () => {
    expect(opAccessCheck(true, true)).toMatchObject({
      id: "agents-1password",
      status: "ok",
      code: "yes",
    });
    expect(opAccessCheck(false, true)).toMatchObject({
      id: "agents-1password",
      status: "warn",
      code: "no",
      settings: "/settings?q=1password",
    });
    expect(opAccessCheck(false, false)).toMatchObject({
      status: "ok",
      code: "no",
    });
  });
});

describe("issue 2472: the agents' rules", () => {
  it("carry the op-access rule, with and without a hand-back", () => {
    for (const handback of [true, false])
      expect(sharedInstructions(undefined, { handback })).toContain(
        "<!-- rule: op-access -->",
      );
  });
});
