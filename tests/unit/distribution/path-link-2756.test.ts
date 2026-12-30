import { afterEach, describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as net from "net";
import * as os from "os";
import * as path from "path";
import {
  createResult,
  parseCreateArgs,
} from "../../../src/distribution/create.js";
import { linkCli } from "../../../src/distribution/path-link.js";

const root = path.resolve(__dirname, "../../..");
const tmps: string[] = [];
afterEach(() => {
  for (const t of tmps.splice(0))
    fs.rmSync(t, { recursive: true, force: true });
});

function exe(file: string, body: string): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  return file;
}

function rig() {
  const t = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "den-path-link-")),
  );
  tmps.push(t);
  const home = path.join(t, "home");
  const system = path.join(t, "usr-local-bin");
  fs.mkdirSync(home);
  fs.mkdirSync(system);
  const target = exe(
    path.join(t, "my acme", "bin", "acme"),
    'echo "acme:$*:$(pwd)"',
  );
  const local = path.join(home, ".local", "bin");
  const link = (dirs: string[], to: string = target) =>
    linkCli({
      cli: "acme",
      target: to,
      env: { HOME: home, PATH: [...dirs, "/usr/bin", "/bin"].join(":") },
      systemDirs: [system],
    });
  return { t, home, system, local, target, link };
}

describe("the CLI on the PATH after install (issue 2756)", () => {
  it("the bare command runs the distribution's CLI from any folder", () => {
    const r = rig();
    expect(r.link([r.local])).toMatchObject({
      state: "linked",
      file: path.join(r.local, "acme"),
    });
    const ran = spawnSync("acme", ["status", "a b"], {
      timeout: 90_000,
      killSignal: "SIGKILL",
      cwd: r.t,
      encoding: "utf-8",
      env: { PATH: `${r.local}:/usr/bin:/bin` },
    });
    expect(ran.stdout).toBe(`acme:status a b:${r.t}\n`);
  });

  it("a second run changes nothing", () => {
    const r = rig();
    r.link([r.local]);
    const file = path.join(r.local, "acme");
    const before = fs.statSync(file).mtimeMs;
    expect(r.link([r.local])).toMatchObject({ state: "already", file });
    expect(fs.statSync(file).mtimeMs).toBe(before);
  });

  it("leaves a file of the same name it did not make", () => {
    const r = rig();
    const file = exe(path.join(r.local, "acme"), "echo theirs");
    const before = fs.readFileSync(file, "utf-8");
    expect(r.link([r.local])).toMatchObject({ state: "taken", file });
    expect(fs.readFileSync(file, "utf-8")).toBe(before);
  });

  it("another command of the name earlier on the PATH is reported, not shadowed; node_modules/.bin doesn't count", () => {
    const r = rig();
    const other = exe(path.join(r.t, "other", "acme"), "echo other");
    expect(r.link([path.dirname(other), r.local])).toMatchObject({
      state: "taken",
      file: other,
    });
    expect(fs.existsSync(path.join(r.local, "acme"))).toBe(false);
    const npx = exe(path.join(r.t, "node_modules", ".bin", "acme"), "true");
    expect(r.link([path.dirname(npx), r.local])).toMatchObject({
      state: "linked",
    });
  });

  it("replaces its own link when that install is gone, never a live one", () => {
    const r = rig();
    const old = exe(path.join(r.t, "old", "bin", "acme"), "echo old");
    r.link([r.local], old);
    const file = path.join(r.local, "acme");
    expect(r.link([r.local])).toMatchObject({ state: "taken", file });
    fs.rmSync(path.join(r.t, "old"), { recursive: true });
    expect(r.link([r.local])).toMatchObject({ state: "linked", file });
  });

  function deadEarlier() {
    const r = rig();
    const old = exe(path.join(r.t, "old", "bin", "acme"), "echo old");
    r.link([r.system], old);
    fs.rmSync(path.join(r.t, "old"), { recursive: true });
    return { ...r, dead: path.join(r.system, "acme") };
  }

  it("replaces its own dead link earlier on the PATH than the folder it would pick (issue 2778)", () => {
    const r = deadEarlier();
    expect(r.link([r.system, r.local])).toMatchObject({
      state: "linked",
      file: r.dead,
    });
    expect(fs.existsSync(path.join(r.local, "acme"))).toBe(false);
    const ran = spawnSync("acme", [], {
      timeout: 90_000,
      killSignal: "SIGKILL",
      cwd: r.t,
      encoding: "utf-8",
      env: { PATH: `${r.system}:${r.local}:/usr/bin:/bin` },
    });
    expect(ran.stdout).toBe(`acme::${r.t}\n`);
  });

  it("reports a dead link it can't replace as failed, not as someone else's (issue 2778)", () => {
    const r = deadEarlier();
    fs.chmodSync(r.system, 0o555);
    try {
      expect(r.link([r.system, r.local])).toMatchObject({
        state: "failed",
        file: r.dead,
      });
    } finally {
      fs.chmodSync(r.system, 0o755);
    }
  });

  it("leaves a live install's link earlier on the PATH (issue 2778)", () => {
    const r = rig();
    const other = exe(path.join(r.t, "other", "bin", "acme"), "echo other");
    r.link([r.system], other);
    const file = path.join(r.system, "acme");
    const before = fs.readFileSync(file, "utf-8");
    expect(r.link([r.system, r.local])).toMatchObject({ state: "taken", file });
    expect(fs.readFileSync(file, "utf-8")).toBe(before);
  });

  it("DEN_CLI_LINK=off writes nothing (issue 2778)", () => {
    const r = rig();
    const out = linkCli({
      cli: "acme",
      target: r.target,
      env: { HOME: r.home, PATH: r.local, DEN_CLI_LINK: "off" },
      systemDirs: [r.system],
    });
    expect(out).toEqual({ state: "off" });
    expect(fs.existsSync(path.join(r.local, "acme"))).toBe(false);
  });

  it("uses a system folder on the PATH when ~/.local/bin isn't on it", () => {
    const r = rig();
    expect(r.link([r.system])).toMatchObject({
      state: "linked",
      file: path.join(r.system, "acme"),
    });
    expect(fs.existsSync(path.join(r.local, "acme"))).toBe(false);
  });

  it("with no folder on the PATH to write, links in ~/.local/bin and says what to add", () => {
    const r = rig();
    expect(r.link([])).toMatchObject({
      state: "off_path",
      file: path.join(r.local, "acme"),
      dir: r.local,
    });
    expect(fs.existsSync(path.join(r.local, "acme"))).toBe(true);
  });
});

describe("where install links it (issue 2756)", () => {
  const free = {
    inUse: (p: number) =>
      new Promise<boolean>((done) => {
        const s = net.createServer();
        s.once("error", () => done(true));
        s.listen(p, "127.0.0.1", () => s.close(() => done(false)));
      }),
  };

  it("create links the new distribution's own command", async () => {
    const r = rig();
    const dir = path.join(r.t, "acme");
    const out = await createResult(
      parseCreateArgs(["acme", dir], r.t),
      r.t,
      "1.0.0",
      {
        ...free,
        link: { env: { HOME: r.home, PATH: r.local }, systemDirs: [] },
      },
    );
    expect(out.command).toMatchObject({
      state: "linked",
      file: path.join(r.local, "acme"),
    });
    expect(fs.readFileSync(out.command!.file!, "utf-8")).toContain(
      path.join(dir, "bin", "acme"),
    );
  });

  it("service install links it too", () => {
    const r = rig();
    const dist = path.join(r.t, "dist");
    fs.cpSync(path.join(root, "examples", "distribution"), dist, {
      recursive: true,
    });
    const shims = path.join(r.t, "shims");
    exe(path.join(shims, "launchctl"), '[ "$1" = print ] && exit 113\nexit 0');
    exe(path.join(shims, "plutil"), "exit 0");
    const run = spawnSync(
      "bash",
      [path.join(root, "service", "install.sh"), "install"],
      {
        timeout: 300_000,
        killSignal: "SIGKILL",
        encoding: "utf-8",
        env: {
          HOME: r.home,
          PATH: `${shims}:${path.dirname(process.execPath)}:/usr/bin:/bin`,
          DEN_ROOT: dist,
          DEN_SERVICE_LOGS: path.join(r.t, "logs"),
          DEN_SERVICE_NODE: process.execPath,
          DEN_SERVICE_READY_CHECK: "external",
          DEN_CLI_LINK_SYSTEM_DIRS: "",
        },
      },
    );
    expect(run.status).toBe(0);
    const made = fs.readdirSync(r.local);
    expect(made).toHaveLength(1);
  });
});
