import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { ChildProcess, execFileSync, spawn } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const ROOT = path.join(__dirname, "../../..");
const FRONT = path.join(ROOT, "scripts/pw-front.mjs");

const FAKE_SERVER = `
import net from "node:net";
import { spawn } from "node:child_process";
const port = Number(process.argv[2]);
const marker = process.argv[3];
const hold = "setInterval(() => {}, 1e9)";
let n = 0;
net.createServer((c) => {
  c.once("data", () => {
    c.write("HTTP/1.1 101 Switching Protocols\\r\\nUpgrade: websocket\\r\\n\\r\\n");
    spawn(process.execPath, ["-e", hold, "fake-browser-" + marker + "-" + ++n], { stdio: "ignore" });
    const away = "require('child_process').spawn(process.execPath, ['-e', '" + hold + "', 'fake-browser-" + marker + "-left'], { detached: true, stdio: 'ignore' }).unref(); " + hold;
    spawn(process.execPath, ["-e", away, "fake-browser-" + marker + "-mid"], { stdio: "ignore" });
  });
  c.on("error", () => {});
}).listen(port, "127.0.0.1", () => process.stdout.write("Listening on ws://127.0.0.1:" + port + "/\\n"));
`;

const FRONT_RUN = `
import { spawn } from "node:child_process";
const { startFront } = await import(process.argv[2]);
const opts = JSON.parse(process.argv[3]);
let starts = 0;
const front = startFront({
  ...opts,
  port: 0,
  host: "127.0.0.1",
  sweep: false,
  log: () => {},
  serverCmd: (port) =>
    ++starts === opts.failNth
      ? ["/nonexistent/pw-front-3540-server", []]
      : [process.execPath, [process.argv[4], String(port), opts.marker]],
});
await front.ready;
process.stdout.write("port " + front.port + "\\n");
process.on("SIGTERM", () => front.close().then(() => process.exit(0)));
`;

const CLIENT = `
import net from "node:net";
const [port, mode] = [Number(process.argv[2]), process.argv[3] ?? "answer"];
const freezeMs = mode.startsWith("freeze:") ? Number(mode.slice(7)) : 0;
const pong = Buffer.from([0x8a, 0x80, 0, 0, 0, 0]);
const c = net.connect(port, "127.0.0.1", () => c.write("GET / HTTP/1.1\\r\\nUpgrade: websocket\\r\\n\\r\\n"));
let upAt = 0;
c.on("data", (d) => {
  if (!upAt && d.includes("101")) {
    upAt = Date.now();
    process.stdout.write("up\\n");
  }
  if (d.includes(Buffer.from([0x89, 0x00])) && mode !== "mute" && Date.now() - upAt >= freezeMs) c.write(pong);
});
c.on("close", () => process.exit(0));
`;

let dir: string;
const kids: ChildProcess[] = [];

function file(name: string, text: string): string {
  const p = path.join(dir, name);
  fs.writeFileSync(p, text);
  return p;
}

function browsers(marker: string): string[] {
  const out = execFileSync("ps", ["-A", "-o", "command="], {
    encoding: "utf-8",
    timeout: 10_000,
    killSignal: "SIGKILL",
  });
  return out.split("\n").filter((l) => l.includes(`fake-browser-${marker}-`));
}

function lineFrom(child: ChildProcess, re: RegExp): Promise<RegExpMatchArray> {
  return new Promise((resolve, reject) => {
    let seen = "";
    const t = setTimeout(
      () => reject(new Error(`no ${re} in: ${seen}`)),
      20_000,
    );
    child.stdout!.on("data", (d) => {
      seen += String(d);
      const m = seen.match(re);
      if (m) {
        clearTimeout(t);
        resolve(m);
      }
    });
  });
}

async function until(check: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return check();
}

function run(script: string, args: string[]): ChildProcess {
  const c = spawn(process.execPath, [script, ...args], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  kids.push(c);
  return c;
}

async function front(
  marker: string,
  opts: Record<string, number> = {},
): Promise<number> {
  const f = run(path.join(dir, "front-run.mjs"), [
    FRONT,
    JSON.stringify({ marker, killGraceMs: 500, scanMs: 100, ...opts }),
    path.join(dir, "fake-server.mjs"),
  ]);
  return Number((await lineFrom(f, /port (\d+)/))[1]);
}

function connect(port: number, mode = "answer"): ChildProcess {
  return run(path.join(dir, "client.mjs"), [String(port), mode]);
}

async function client(port: number, mode = "answer"): Promise<ChildProcess> {
  const c = connect(port, mode);
  await lineFrom(c, /up/);
  return c;
}

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pw-front-3540-"));
  file("fake-server.mjs", FAKE_SERVER);
  file("front-run.mjs", FRONT_RUN);
  file("client.mjs", CLIENT);
});

afterAll(() => {
  for (const k of kids) k.kill("SIGKILL");
  spawn("pkill", ["-KILL", "-f", "fake-browser-t"], { stdio: "ignore" });
  fs.rmSync(dir, { recursive: true, force: true });
}, 30_000);

describe("issue 3540: a test box's browsers end with their run", () => {
  it("ends every browser of a run that closes, and of one whose client is killed, while another run keeps its own", async () => {
    const port = await front("t1");
    const keeper = await client(port);
    expect(await until(() => browsers("t1").length === 3, 10_000)).toBe(true);

    const done = await client(port);
    expect(await until(() => browsers("t1").length === 6, 10_000)).toBe(true);
    done.kill("SIGTERM");
    expect(await until(() => browsers("t1").length === 3, 10_000)).toBe(true);

    const killed = await client(port);
    expect(await until(() => browsers("t1").length === 6, 10_000)).toBe(true);
    killed.kill("SIGKILL");
    expect(await until(() => browsers("t1").length === 3, 10_000)).toBe(true);

    expect(keeper.exitCode).toBeNull();
    expect(browsers("t1").some((l) => l.includes("-left"))).toBe(true);
  }, 60_000);

  it("ends only the run whose server fails to start; the box's other runs and the front live on", async () => {
    const port = await front("t4", { failNth: 2 });
    const keeper = await client(port);
    expect(await until(() => browsers("t4").length === 3, 10_000)).toBe(true);

    const failed = connect(port);
    expect(await until(() => failed.exitCode !== null, 10_000)).toBe(true);

    const next = await client(port);
    expect(await until(() => browsers("t4").length === 6, 10_000)).toBe(true);
    expect(keeper.exitCode).toBeNull();
    expect(next.exitCode).toBeNull();
  }, 30_000);

  it("ends a run whose client stops answering pings", async () => {
    const port = await front("t2", { pingMs: 200, deadMs: 1_500, missed: 3 });
    await client(port, "mute");
    expect(await until(() => browsers("t2").length === 3, 10_000)).toBe(true);
    expect(await until(() => browsers("t2").length === 0, 10_000)).toBe(true);
  }, 30_000);

  it("keeps a run whose client freezes for half the time without an answer", async () => {
    const port = await front("t3", { pingMs: 200, deadMs: 3_000, missed: 3 });
    const frozen = await client(port, "freeze:1500");
    expect(await until(() => browsers("t3").length === 3, 10_000)).toBe(true);
    expect(await until(() => browsers("t3").length < 3, 4_500)).toBe(false);
    expect(frozen.exitCode).toBeNull();
  }, 30_000);

  it("waits a minute and three missed pings before it calls a run gone", async () => {
    const js = `const m = await import(${JSON.stringify(FRONT)}); process.stdout.write(JSON.stringify(m.DEFAULTS));`;
    const d = JSON.parse(
      execFileSync(process.execPath, ["--input-type=module", "-e", js], {
        encoding: "utf-8",
        timeout: 30_000,
        killSignal: "SIGKILL",
      }),
    );
    expect(d.deadMs).toBeGreaterThanOrEqual(60_000);
    expect(d.missed).toBeGreaterThanOrEqual(3);
    expect(d.pingMs * d.missed).toBeLessThanOrEqual(d.deadMs);
  });
});
