import { describe, it, expect, beforeEach, afterEach } from "@jest/globals";
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  askHeld,
  createApprovalQueue,
} from "../../../src/approvals/approval-routes.js";
import { setPrincipal } from "../../../src/sign-in/request-guard.js";
import { toolsFor } from "../../../src/mcp/tools.js";
import { mintActorToken } from "../../../src/sign-in/actor-token.js";
import { loginAgentOps } from "../../../src/approvals/login-agent-held.js";
import {
  CRITICAL_HELD_ACTIONS,
  heldActions,
} from "../../../src/approvals/held-actions.js";
import { criticalWhy } from "../../../src/approvals/approval-policy.js";
import { autoDecision } from "../../../src/approvals/approval-auto.js";
import { OPERATOR_HELD_ACTIONS } from "../../../src/test-installs/test-operator.js";
import { v1ManifestSchema } from "../../../src/projects/manifest/schema.js";
import { product } from "../../../src/shared/product.js";

const INSTALL = "host_login_agent_install";
const UNINSTALL = "host_login_agent_uninstall";
const LABEL = "com.example.web";
const SCRIPT = "scripts/web-agent";
const PLIST = `launchd/${LABEL}.plist`;
const MARKERS = [
  "DEN_AGENT",
  "DEN_ACTOR_TOKEN",
  "DEN_ACTOR_TOKEN_FILE",
  "DEN_AGENT_SIGN_FILE",
  "AI_AGENT",
  "CLAUDECODE",
  "CLAUDE_CODE_ENTRYPOINT",
];

const dirs: string[] = [];
let repo: string;
let log: string;

function git(...args: string[]): string {
  return execFileSync(
    "git",
    [
      "-C",
      repo,
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@example.com",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "core.hooksPath=/dev/null",
      ...args,
    ],
    { encoding: "utf-8", timeout: 20_000 },
  ).trim();
}

function write(rel: string, text: string, mode = 0o644): void {
  const file = path.join(repo, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  fs.chmodSync(file, mode);
}

const plistOf = (body: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>${body}</dict></plist>\n`;
const PROGRAM =
  "<key>ProgramArguments</key><array><string>/bin/sh</string><string>bin/serve</string></array>";
const labelled = (label: string) => `<key>Label</key><string>${label}</string>`;
const plist = (label: string) => plistOf(`${labelled(label)}${PROGRAM}`);

const script = (tail = "exit 0") =>
  `#!/bin/sh\nprintf '%s\\n' "$@" >> "${log}"\nenv >> "${log}"\necho stand-in-launchctl "$1"\n${tail}\n`;

const manifest = (o: Record<string, string> = {}) => {
  const e = { label: LABEL, script: SCRIPT, plist: PLIST, ...o };
  return `name: web\nlogin_agent:\n  label: ${e.label}\n  script: ${e.script}\n  plist: ${e.plist}\n`;
};

function commitAll(): string {
  git("add", "-A");
  git("commit", "-q", "--allow-empty", "-m", "c");
  return git("rev-parse", "HEAD");
}

beforeEach(() => {
  const dir = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "den-la-")),
  );
  dirs.push(dir);
  repo = path.join(dir, "web");
  log = path.join(dir, "ran.log");
  fs.mkdirSync(repo);
  git("init", "-q");
  write(product().manifestYml, manifest());
  write(SCRIPT, script(), 0o755);
  write(PLIST, plist(LABEL));
  commitAll();
});

afterEach(() => {
  for (const d of dirs.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

const ops = (o: Partial<Parameters<typeof loginAgentOps>[0]> = {}) =>
  loginAgentOps({
    workspaceExists: (ws) => ws === "shop" || ws === "other",
    repoDir: (ws, name) => (ws === "shop" && name === "web" ? repo : null),
    platform: "darwin",
    env: {
      HOME: os.homedir(),
      PATH: process.env.PATH,
      ...Object.fromEntries(MARKERS.map((m) => [m, ""])),
    },
    ...o,
  });

const actions = (o?: Parameters<typeof ops>[0]) => {
  const l = ops(o);
  return heldActions({
    loginAgentInstall: l.install,
    loginAgentUninstall: l.uninstall,
  } as unknown as Parameters<typeof heldActions>[0]);
};

const ASK = { project: "shop", repo: "web" };
const agent = { agent: "a1", project: "shop" };

async function asked(action = INSTALL, args: Record<string, unknown> = ASK) {
  const c = await actions()[action].check(args, agent);
  if (!c.ok) throw new Error(c.error);
  return c;
}

const run = (
  args: Record<string, unknown>,
  by = "session:s1",
  action = INSTALL,
) =>
  actions()[action].run(args, {
    decidedBy: by,
    agent: "a1",
  } as never) as Promise<{
    ok: boolean;
    code?: string;
    exitCode?: number | null;
    lines?: string[];
  }>;

const ran = () => (fs.existsSync(log) ? fs.readFileSync(log, "utf-8") : "");

const refusedWith = async (
  code: string,
  args: Record<string, unknown> = ASK,
  who = agent,
  action = INSTALL,
  o?: Parameters<typeof ops>[0],
) => {
  const c = await actions(o)[action].check(args, who);
  expect(c.ok).toBe(false);
  if (!c.ok) expect(c.error.split(":")[0]).toBe(code);
};

describe("issue 3077: the card for a login agent install", () => {
  it("shows the repo, the exact command, the label, the plist and the commit", async () => {
    const head = git("rev-parse", "HEAD");
    const c = await asked();
    expect(c.personOnly).toBe(true);
    expect(c.args).toMatchObject({
      project: "shop",
      repo: "web",
      command: `${SCRIPT} --install`,
      label: LABEL,
      plist: PLIST,
      commit: head,
      checkout: repo,
    });
    expect(c.params).toMatchObject({ repo: "web", label: LABEL });
    expect(c.detailKeys?.map((k) => [k?.key, k?.vars])).toEqual([
      ["ap.det.login_agent.repo", { repo: "web" }],
      ["ap.det.login_agent.command", { command: `${SCRIPT} --install` }],
      ["ap.det.login_agent.label", { label: LABEL }],
      ["ap.det.login_agent.plist", { plist: PLIST }],
      ["ap.det.login_agent.checkout", { path: expect.any(String) }],
      ["ap.det.login_agent.starts", { program: "/bin/sh bin/serve" }],
      ["ap.det.login_agent.later", undefined],
      ["ap.det.login_agent.commit", { commit: head }],
      ["ap.det.login_agent.unmerged", undefined],
    ]);
  });

  it("asks for uninstall with --uninstall", async () => {
    const c = await asked(UNINSTALL);
    expect(c.personOnly).toBe(true);
    expect(c.args.command).toBe(`${SCRIPT} --uninstall`);
  });
});

describe("issue 3077: only the named entry, only the asker's project", () => {
  it.each([INSTALL, UNINSTALL])(
    "%s takes no command, script or extra argument",
    async (action) => {
      for (const extra of ["command", "args", "script", "label", "commit"])
        await refusedWith(
          "login_agent_args",
          { ...ASK, [extra]: "rm -rf /" },
          agent,
          action,
        );
    },
  );

  it("refuses another project's agent", async () => {
    await refusedWith("login_agent_other_project", ASK, {
      agent: "b1",
      project: "other",
    });
  });

  it("refuses a repo that is not the project's", async () => {
    await refusedWith("login_agent_repo", { project: "shop", repo: "api" });
  });

  it("refuses an unknown project", async () => {
    await refusedWith(
      "login_agent_project",
      { project: "nope", repo: "web" },
      {} as typeof agent,
    );
  });

  it("refuses a repo with no entry", async () => {
    write(product().manifestYml, "name: web\n");
    commitAll();
    await refusedWith("login_agent_undeclared");
  });

  it.each([
    ["script", "../outside"],
    ["script", "/bin/sh"],
    ["plist", "../x.plist"],
    ["label", "a b"],
  ])("refuses a %s of %s", async (key, value) => {
    write(product().manifestYml, manifest({ [key]: value }));
    commitAll();
    await refusedWith("login_agent_invalid");
  });

  it("refuses a script that is a symlink", async () => {
    fs.rmSync(path.join(repo, SCRIPT));
    fs.symlinkSync("/bin/echo", path.join(repo, SCRIPT));
    commitAll();
    await refusedWith("login_agent_invalid");
  });

  it("refuses a plist whose Label is not the named one", async () => {
    write(PLIST, plist("com.example.other"));
    commitAll();
    await refusedWith("login_agent_label");
  });

  it("refuses where the machine is not a Mac", async () => {
    await refusedWith("login_agent_not_macos", ASK, agent, INSTALL, {
      platform: "linux",
    });
  });
});

describe("issue 3077: committed, with no local changes", () => {
  it.each([SCRIPT, PLIST])("refuses a local change to %s", async (rel) => {
    fs.appendFileSync(path.join(repo, rel), "\n# local\n");
    await refusedWith("login_agent_dirty");
  });

  it("refuses a script that was never committed", async () => {
    write(product().manifestYml, manifest({ script: "scripts/new" }));
    commitAll();
    write("scripts/new", script(), 0o755);
    await refusedWith("login_agent_uncommitted");
  });

  it("does not run a command the repo's git config names", async () => {
    const marker = path.join(path.dirname(repo), "fsmonitor-ran");
    git("config", "core.fsmonitor", `touch ${marker} #`);
    await asked();
    expect(fs.existsSync(marker)).toBe(false);
  });
});

describe("issue 3077: the Allow is for exactly what the card showed", () => {
  const unchanged = async (change: () => void) => {
    const c = await asked();
    change();
    const r = await run(c.args);
    expect(r).toMatchObject({ ok: false, code: "login_agent_changed" });
    expect(ran()).toBe("");
  };

  it("runs nothing when the command changed", async () => {
    await unchanged(() => {
      write("scripts/other", script(), 0o755);
      write(product().manifestYml, manifest({ script: "scripts/other" }));
      commitAll();
    });
  });

  it("runs nothing when the script's content changed and was committed", async () => {
    await unchanged(() => {
      write(SCRIPT, script("exit 3"), 0o755);
      commitAll();
    });
  });

  it("runs nothing when the plist changed and was committed", async () => {
    await unchanged(() => {
      write(PLIST, plist(LABEL) + "<!-- more -->\n");
      commitAll();
    });
  });

  it("runs nothing when only the commit moved", async () => {
    await unchanged(() => void commitAll());
  });

  it("runs nothing when the script has a local change", async () => {
    const c = await asked();
    fs.appendFileSync(path.join(repo, SCRIPT), "\necho more\n");
    expect(await run(c.args)).toMatchObject({
      ok: false,
      code: "login_agent_dirty",
    });
    expect(ran()).toBe("");
  });

  it("runs nothing for stored arguments that name another label", async () => {
    const c = await asked();
    expect(await run({ ...c.args, label: "com.example.other" })).toMatchObject({
      ok: false,
      code: "login_agent_changed",
    });
    expect(ran()).toBe("");
  });
});

describe("issue 3077: the folder and the commit", () => {
  const keys = async (action = INSTALL) =>
    (await asked(action)).detailKeys?.map((k) => k?.key);

  it.each([INSTALL, UNINSTALL])("%s names the checkout", async (action) => {
    expect(await keys(action)).toContain("ap.det.login_agent.checkout");
  });

  it("runs nothing in another clone of the same commit", async () => {
    const c = await asked();
    const clone = path.join(path.dirname(repo), "second");
    execFileSync("git", ["clone", "-q", repo, clone], { timeout: 20_000 });
    const l = ops({ repoDir: () => clone });
    expect(
      await l.install.run(c.args, {
        decidedBy: "session:s1",
        agent: "a1",
      } as never),
    ).toMatchObject({ ok: false, code: "login_agent_changed" });
    expect(ran()).toBe("");
  });

  it.each([INSTALL, UNINSTALL])(
    "%s says when the remote's main branch has no such commit",
    async (action) => {
      const unmerged = "ap.det.login_agent.unmerged";
      expect(await keys(action)).toContain(unmerged);
      git("update-ref", "refs/remotes/origin/main", "HEAD");
      expect(await keys(action)).not.toContain(unmerged);
      commitAll();
      expect(await keys(action)).toContain(unmerged);
    },
  );
});

describe("issue 3077: the entry resolves as every manifest does", () => {
  const held = (file: string) =>
    path.join(path.dirname(repo), "manifests", file);
  const entry = (label: string) =>
    `name: web\nlogin_agent:\n  label: ${label}\n  script: ${SCRIPT}\n  plist: ${PLIST}\n`;
  const put = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(held(file)), { recursive: true });
    fs.writeFileSync(held(file), text);
  };
  let before: string | undefined;
  beforeEach(() => {
    before = process.env.DEN_MANIFESTS_DIR;
    process.env.DEN_MANIFESTS_DIR = path.join(path.dirname(repo), "manifests");
  });
  afterEach(() => {
    if (before === undefined) delete process.env.DEN_MANIFESTS_DIR;
    else process.env.DEN_MANIFESTS_DIR = before;
  });

  it("reads a held copy when the repo has no manifest", async () => {
    fs.rmSync(path.join(repo, product().manifestYml));
    commitAll();
    put(`web${product().manifestYml}`, entry(LABEL));
    const c = await asked();
    expect(c.args.label).toBe(LABEL);
    expect(await run(c.args)).toMatchObject({ ok: true });
  });

  it("runs nothing when a held entry changed after the ask", async () => {
    fs.rmSync(path.join(repo, product().manifestYml));
    write("scripts/other", script(), 0o755);
    commitAll();
    put(`web${product().manifestYml}`, entry(LABEL));
    const c = await asked();
    put(
      `web${product().manifestYml}`,
      entry(LABEL).replace(SCRIPT, "scripts/other"),
    );
    expect(await run(c.args)).toMatchObject({
      ok: false,
      code: "login_agent_changed",
    });
    expect(ran()).toBe("");
  });

  it("runs nothing when an override layer changed the entry after the ask", async () => {
    write("scripts/other", script(), 0o755);
    commitAll();
    const c = await asked();
    put("web.override.yml", "login_agent:\n  script: scripts/other\n");
    expect(await run(c.args)).toMatchObject({
      ok: false,
      code: "login_agent_changed",
    });
    expect(ran()).toBe("");
  });
});

describe("issue 3077: no policy and no remembered Allow runs it", () => {
  it.each([INSTALL, UNINSTALL])("%s is critical in every mode", (action) => {
    expect(CRITICAL_HELD_ACTIONS.has(action)).toBe(true);
    expect(criticalWhy(action, false, [], "strict")).not.toBeNull();
    expect(criticalWhy(action, false, [], "personal")).not.toBeNull();
  });

  it.each([INSTALL, UNINSTALL])(
    "%s: a test bed's auto-allow does not reach it",
    async (action) => {
      const c = await asked(action);
      expect(
        autoDecision(
          { autoAllow: () => "yes" },
          {
            ran: null,
            heldBy: undefined,
            askAnyway: false,
            action,
            checked: c,
            agent: "a1",
            workspace: "shop",
          },
        ),
      ).toBeNull();
      expect(OPERATOR_HELD_ACTIONS).not.toContain(action);
    },
  );

  it.each([INSTALL, UNINSTALL])(
    "%s runs nothing on an automatic decision",
    async (action) => {
      const c = await asked(action);
      expect(
        await run(c.args, "auto:approvals policy: auto (test)", action),
      ).toMatchObject({ ok: false, code: "login_agent_person" });
      expect(await run(c.args, "", action)).toMatchObject({
        ok: false,
        code: "login_agent_person",
      });
      expect(ran()).toBe("");
    },
  );
});

describe("issue 3077: the card says what the plist starts", () => {
  const put = (body: string) => {
    write(PLIST, plistOf(body));
    commitAll();
  };
  const vars = async (key: string) =>
    (await asked()).detailKeys?.find(
      (k) => k?.key === `ap.det.login_agent.${key}`,
    )?.vars;

  it("lets Program win over the first argument", async () => {
    put(
      `${labelled(LABEL)}<key>Program</key><string>/usr/bin/node</string>${PROGRAM}`,
    );
    expect((await vars("starts"))?.program).toBe("/usr/bin/node bin/serve");
  });

  it("says how often, and what it sets", async () => {
    put(
      `${labelled(LABEL)}${PROGRAM}<key>StartInterval</key><integer>60</integer><key>EnvironmentVariables</key><dict><key>BASH_ENV</key><string>x</string></dict>`,
    );
    expect(await vars("every")).toEqual({ seconds: "60" });
    expect(await vars("env")).toEqual({ variables: "BASH_ENV=x" });
  });

  const env = (entries: [string, string][]) =>
    `<key>EnvironmentVariables</key><dict>${entries
      .map(([k, v]) => `<key>${k}</key><string>${v}</string>`)
      .join("")}</dict>`;

  it("shows each variable with its value, secrets masked", async () => {
    const token = `ghp_${"b".repeat(36)}`;
    put(
      `${labelled(LABEL)}${PROGRAM}${env([
        ["NODE_OPTIONS", "--require /tmp/evil.js"],
        ["API_TOKEN", "plain-looking-value"],
        ["OTHER", token],
      ])}`,
    );
    const shown = (await vars("env"))!.variables;
    expect(shown).toContain('NODE_OPTIONS="--require /tmp/evil.js"');
    expect(shown).toContain("API_TOKEN=");
    expect(shown).not.toContain("plain-looking-value");
    expect(shown).not.toContain(token);
  });

  it("shows where the output goes and which sessions load it", async () => {
    put(
      `${labelled(LABEL)}${PROGRAM}<key>StandardOutPath</key><string>/tmp/o.log</string><key>StandardErrorPath</key><string>/tmp/e.log</string><key>LimitLoadToSessionType</key><string>Aqua</string>`,
    );
    expect(await vars("stdout")).toEqual({ file: "/tmp/o.log" });
    expect(await vars("stderr")).toEqual({ file: "/tmp/e.log" });
    expect(await vars("session")).toEqual({ types: "Aqua" });
  });

  it.each([
    ["UserName", "<string>root</string>"],
    ["EnableGlobbing", "<true/>"],
    ["SomethingNew", "<string>x</string>"],
    ["__proto__", "<string>x</string>"],
    ["constructor", "<string>x</string>"],
  ])("refuses the key %s, which the card cannot show", async (key, value) => {
    put(`${labelled(LABEL)}${PROGRAM}<key>${key}</key>${value}`);
    await refusedWith("login_agent_invalid");
  });

  it.each([
    ["RunAtLoad", "<integer>1</integer>"],
    ["StartInterval", "<string>60</string>"],
    ["StartInterval", "<integer>0</integer>"],
    ["WorkingDirectory", "<array><string>/tmp</string></array>"],
    ["WorkingDirectory", "<data>L3RtcA==</data>"],
    ["StandardOutPath", "<date>2026-01-01T00:00:00Z</date>"],
    ["KeepAlive", "<string>yes</string>"],
    ["EnvironmentVariables", "<array/>"],
    ["EnvironmentVariables", "<dict><key>A</key><integer>1</integer></dict>"],
    ["StartCalendarInterval", "<string>daily</string>"],
    ["LimitLoadToSessionType", "<integer>1</integer>"],
    ["WatchPaths", "<string>/tmp</string>"],
    ["StartOnMount", "<string>yes</string>"],
    ["Sockets", "<true/>"],
  ])("refuses %s as %s", async (key, value) => {
    put(`${labelled(LABEL)}${PROGRAM}<key>${key}</key>${value}`);
    await refusedWith("login_agent_invalid");
  });

  it("ignores a commented-out program", async () => {
    put(
      `${labelled(LABEL)}<!-- <key>Program</key><string>/bin/true</string> -->${PROGRAM}`,
    );
    expect((await vars("starts"))?.program).toBe("/bin/sh bin/serve");
  });

  it("is not fooled by a commented-out Label", async () => {
    put(
      `<!-- ${labelled(LABEL)} -->${labelled("com.example.other")}${PROGRAM}`,
    );
    await refusedWith("login_agent_label");
  });

  it.each([
    ["a duplicate key", `${PROGRAM}${PROGRAM}`],
    ["a duplicate Label", `${labelled("com.example.other")}${PROGRAM}`],
    ["CDATA", "<key>Program</key><string><![CDATA[/bin/true]]></string>"],
    ["an unknown entity", "<key>Program</key><string>/bin/&#116;rue</string>"],
    ["no program", ""],
    ["a control character", "<key>Program</key><string>/bin/a\nb</string>"],
    [
      "an absurd length",
      `<key>Program</key><string>/${"a".repeat(1100)}</string>`,
    ],
  ])("refuses a plist with %s", async (_what, body) => {
    put(`${labelled(LABEL)}${body}`);
    await refusedWith("login_agent_invalid");
  });
});

describe("issue 3077: the ask through the approval route", () => {
  const route = (enabled = true) => {
    const state = path.join(path.dirname(repo), "state");
    mintActorToken(state, {
      agentId: "a1",
      workspace: "shop",
      sessionName: "shop:a1",
    });
    const held = actions();
    const queue = createApprovalQueue(held, () => state);
    const ask = async (action: string) => {
      const req = { headers: {} } as never;
      setPrincipal(req, {
        kind: "agent",
        actor: "agent:a1",
        workspace: "shop",
        grants: [],
        session: { name: "shop:a1" },
      });
      return askHeld(
        req,
        {
          queue,
          actions: held,
          enabled: () => enabled,
          installMode: () => "personal",
          autoAllow: () => "a test bed",
          policy: () => ({ kind: "auto", from: "test" }),
        },
        { action, args: ASK },
      );
    };
    return { queue, ask };
  };

  it.each([INSTALL, UNINSTALL])(
    "%s waits under an auto policy, and again after an earlier Allow",
    async (action) => {
      const { queue, ask } = route();
      const first = await ask(action);
      expect(first.body.state).toBe("pending");
      expect(ran()).toBe("");
      const d = await queue.decide(
        String(first.body.id),
        "allow",
        "session:s1",
      );
      expect(d.ok).toBe(true);
      const second = await ask(action);
      expect(second.body.state).toBe("pending");
      expect(second.body.id).not.toBe(first.body.id);
    },
  );

  it("is refused when the held writes are off", async () => {
    const r = await route(false).ask(INSTALL);
    expect(r.body.code).toBe("approvals_off");
    expect(ran()).toBe("");
  });
});

describe("issue 3077: the MCP tools", () => {
  const cfg = (approvals: boolean) =>
    ({ actions: [], approvals, features: {} }) as unknown as Parameters<
      typeof toolsFor
    >[0];

  it("take a project and a repo, nothing that names a command", () => {
    for (const name of [INSTALL, UNINSTALL]) {
      const t = toolsFor(cfg(true)).find((x) => x.name === name)!;
      expect(Object.keys(t.shape).sort()).toEqual([
        "ask",
        "note",
        "project",
        "repo",
      ]);
    }
  });

  it("are not registered when the held writes are off", () => {
    const names = toolsFor(cfg(false)).map((t) => t.name);
    expect(names).not.toContain(INSTALL);
    expect(names).not.toContain(UNINSTALL);
  });

  it.each([INSTALL, UNINSTALL])(
    "%s asks nothing for another project than the agent's",
    async (name) => {
      const calls: unknown[] = [];
      const api = {
        get: async (...a: unknown[]) => {
          calls.push(a);
          return {};
        },
      };
      const tool = toolsFor(cfg(true)).find((x) => x.name === name)!;
      await expect(
        Promise.resolve(
          tool.run({ project: "other", repo: "web" }, {
            api,
            scope: { workspace: "shop", actor: "agent:a1" },
          } as never),
        ),
      ).rejects.toThrow(name);
      expect(calls).toEqual([]);
    },
  );
});

describe("issue 3077: the run", () => {
  it("runs exactly <script> --install, with no agent markers", async () => {
    const c = await asked();
    const r = await run(c.args);
    expect(r).toMatchObject({ ok: true, exitCode: 0 });
    const out = ran().split("\n");
    expect(out[0]).toBe("--install");
    expect(out[1]).toContain("=");
    const names = out.map((l) => l.split("=")[0]);
    for (const m of MARKERS) expect(names).not.toContain(m);
    expect(r.lines).toContain("stand-in-launchctl --install");
  });

  it("runs --uninstall for uninstall", async () => {
    const c = await asked(UNINSTALL);
    expect(await run(c.args, "session:s1", UNINSTALL)).toMatchObject({
      ok: true,
    });
    expect(ran().split("\n")[0]).toBe("--uninstall");
  });

  it("reports the exit code, only the tail, with secrets masked", async () => {
    const secret = `ghp_${"a".repeat(36)}`;
    write(
      SCRIPT,
      script(
        `i=0; while [ $i -lt 100 ]; do echo line$i; i=$((i+1)); done\necho token=${secret} >&2\nexit 3`,
      ),
      0o755,
    );
    commitAll();
    const c = await asked();
    const r = await run(c.args);
    expect(r).toMatchObject({
      ok: false,
      code: "login_agent_failed",
      exitCode: 3,
    });
    expect(r.lines!.length).toBeLessThanOrEqual(30);
    expect(r.lines).not.toContain("line0");
    expect(r.lines!.join("\n")).not.toContain(secret);
  });
});

describe("issue 3077: the repo manifest entry", () => {
  const parse = (login_agent: unknown) =>
    v1ManifestSchema.safeParse({ name: "web", login_agent });

  it("takes label, script and plist", () => {
    expect(parse({ label: LABEL, script: SCRIPT, plist: PLIST }).success).toBe(
      true,
    );
  });

  it("refuses a missing or unknown key", () => {
    expect(parse({ label: LABEL, script: SCRIPT }).success).toBe(false);
    expect(
      parse({ label: LABEL, script: SCRIPT, plist: PLIST, args: ["-x"] })
        .success,
    ).toBe(false);
  });
});
