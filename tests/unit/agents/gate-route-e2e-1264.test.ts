import { afterAll, describe, expect, it } from "@jest/globals";
import { spawn, spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const HOOK = path.resolve("src/shared/agents/guardrails/pretooluse.mjs");
const CLI = path.resolve("bin/den");
const root = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), "den-route-e2e-")),
);
const gates = path.join(root, "gates");
const work = path.join(root, "work");
const bin = path.join(root, "bin");
fs.mkdirSync(gates);
fs.mkdirSync(work);
fs.mkdirSync(bin);
const settings = (more: Record<string, number> = {}) =>
  fs.writeFileSync(
    path.join(gates, "settings.json"),
    JSON.stringify({
      max_start_load: 0,
      load_hold_per_core: 0,
      cpu_hold_load: 0,
      ...more,
    }),
  );
settings();
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

fs.writeFileSync(
  path.join(bin, "jest"),
  `#!/usr/bin/env bash
for a in "$@"; do printf 'arg[%s]\\n' "$a"; done
printf 'cwd[%s]\\nfoo[%s]\\nslot[%s]\\n' "$PWD" "$FOO" "\${DEN_GATE_SLOT:+held}"
if [ ! -t 0 ]; then printf 'stdin[%s]\\n' "$(cat)"; fi
if [ -n "\${NEST:-}" ]; then "${CLI}" gate run --kind cpu -- printf 'inner ran\\n'; fi
exit "\${EXIT_WITH:-0}"
`,
  { mode: 0o755 },
);

const env = (more: Record<string, string> = {}) => ({
  PATH: `${bin}:${process.env.PATH ?? ""}`,
  HOME: process.env.HOME ?? root,
  DEN_GATE_DIR: gates,
  FOO: "bar baz",
  ...more,
});

function rewrite(command: string): string {
  const r = spawnSync(
    process.execPath,
    [
      HOOK,
      "--gate",
      CLI,
      "--gate-settings",
      path.join(gates, "none.json"),
      "--launch-settings",
      path.resolve("tests/fixtures/no-rules-settings.json"),
    ],
    {
      timeout: 90_000,
      killSignal: "SIGKILL",
      input: JSON.stringify({
        tool_name: "Bash",
        tool_input: { command },
        cwd: work,
      }),
      encoding: "utf-8",
    },
  );
  expect(r.status).toBe(0);
  return JSON.parse(r.stdout).hookSpecificOutput.updatedInput.command;
}

function sh(command: string, more: Record<string, string> = {}) {
  return spawnSync("bash", ["-c", command], {
    cwd: work,
    env: env(more),
    encoding: "utf-8",
    timeout: 60_000,
  });
}

const ended = (r: ReturnType<typeof sh>, status = 0) =>
  expect({ status: r.status, stderr: r.stderr }).toEqual({
    status,
    stderr: expect.any(String),
  });

const FLAG = /^arg\[--maxWorkers=[1-9]\d*\]\n/;

describe("issue 1264: a rewritten run behaves as the agent's own did", () => {
  it("quotes and $VARs reach the program unchanged", () => {
    const cmd = `jest 'it'"'"'s one' "$FOO" '$HOME' "a  b" x\\ y`;
    const plain = sh(cmd);
    const gated = sh(rewrite(cmd));
    ended(plain);
    ended(gated);
    expect(gated.stdout).toMatch(FLAG);
    expect(gated.stdout.replace(FLAG, "")).toBe(
      plain.stdout.replace("slot[]", "slot[held]"),
    );
    expect(plain.stdout).toContain("arg[a  b]\narg[x y]\n");
  }, 90_000);

  it("the agent's folder, environment and exit code carry through", () => {
    const gated = sh(rewrite("jest a.test.ts"), { EXIT_WITH: "3" });
    ended(gated, 3);
    expect(gated.stdout).toContain(`cwd[${work}]\n`);
    expect(gated.stdout).toContain("foo[bar baz]\n");
    expect(gated.stdout).toContain("slot[held]\n");
  }, 90_000);

  it("a nested gate run inside the gated run runs in place, never waits on its own slot", () => {
    const gated = sh(rewrite("jest a.test.ts"), { NEST: "1" });
    ended(gated);
    expect(gated.stdout).toContain("inner ran\n");
  }, 90_000);

  it("with every slot taken, the run says it's waiting and who holds the slot", async () => {
    settings({ cpu_slots: 1 });
    const holder = spawn(
      CLI,
      [
        "gate",
        "run",
        "--kind",
        "cpu",
        "--label",
        "holder",
        "--",
        "bash",
        "-c",
        "read -t 60 x",
      ],
      { cwd: work, env: env(), stdio: ["pipe", "ignore", "ignore"] },
    );
    try {
      for (let i = 0; i < 100; i++) {
        const s = spawnSync(CLI, ["gate", "status"], {
          timeout: 90_000,
          killSignal: "SIGKILL",
          env: env(),
          encoding: "utf-8",
        });
        if (/holds cpu .*"holder"/.test(s.stdout)) break;
        await new Promise((r) => setTimeout(r, 200));
      }
      const r = spawnSync("bash", ["-c", rewrite("jest a.test.ts")], {
        cwd: work,
        env: env(),
        encoding: "utf-8",
        timeout: 8_000,
      });
      expect(r.status).not.toBe(0);
      expect(r.stdout).not.toContain("arg[a.test.ts]");
      expect(`${r.stdout}${r.stderr}`).toMatch(/waiting/i);
      expect(`${r.stdout}${r.stderr}`).toContain("holder");
    } finally {
      const gone = new Promise((r) => holder.once("exit", r));
      holder.stdin?.end();
      if (holder.kill("SIGTERM")) await gone;
      settings();
    }
  }, 90_000);
});
