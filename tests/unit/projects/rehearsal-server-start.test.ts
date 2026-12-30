/**
 * @jest-environment node
 */
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";

const ENGINE = path.resolve(__dirname, "../../..");

async function freePort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  const port = (s.address() as net.AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return port;
}

test("starting Den removes what a cut-off rehearsal left", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rehearsal-start-"));
  const home = path.join(dir, "home");
  const root = path.join(dir, "root");
  const bin = path.join(dir, "bin");
  const asked = path.join(dir, "docker.log");
  const write = (file: string, body: string, mode?: number) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body, mode ? { mode } : undefined);
  };
  fs.mkdirSync(path.join(home, "rehearsals", "abc123"), { recursive: true });
  write(path.join(root, "den.yml"), "product:\n  name: den\n");
  write(path.join(root, "config", "den.yml"), "environments: [local]\n");
  write(
    path.join(bin, "docker"),
    `#!/bin/sh\necho "$@" >> "${asked}"\n`,
    0o755,
  );
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith("DEN_")),
  );
  const server = spawn(
    path.join(ENGINE, "node_modules/.bin/tsx"),
    [path.join(ENGINE, "src/ui/server/index.ts")],
    {
      cwd: root,
      detached: true,
      stdio: "ignore",
      env: {
        ...env,
        HOME: home,
        DEN_HOME: home,
        DEN_ROOT: root,
        PORT: String(await freePort()),
        PATH: `${bin}${path.delimiter}${process.env.PATH}`,
      },
    },
  );
  const seen = () =>
    fs.existsSync(asked) &&
    fs.readFileSync(asked, "utf8").includes("label=den.rehearsal=abc123");
  try {
    const until = Date.now() + 60_000;
    while (!seen() && Date.now() < until && server.exitCode === null)
      await new Promise((r) => setTimeout(r, 200));
    expect(seen()).toBe(true);
  } finally {
    process.kill(-server.pid!, "SIGKILL");
    fs.rmSync(dir, { recursive: true, force: true });
  }
}, 90_000);
