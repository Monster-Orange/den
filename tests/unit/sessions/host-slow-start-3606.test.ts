import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import { spawn } from "child_process";
import * as fs from "fs";
import * as net from "net";
import * as os from "os";
import * as path from "path";
import { ensureHost, hostStart } from "../../../src/sessions/client.js";
import { PROTOCOL_VERSION } from "../../../src/sessions/protocol.js";

let dir: string;
let socket: string;
let server: net.Server | undefined;
let skipped = 0;

function listen(): void {
  server = net.createServer((conn) => {
    conn.on("error", () => undefined);
    conn.on("data", (d) => {
      const { id } = JSON.parse(d.toString().split("\n")[0]) as { id: number };
      conn.write(
        JSON.stringify({
          v: PROTOCOL_VERSION,
          id,
          ok: true,
          pid: 1,
          startedAt: new Date().toISOString(),
        }) + "\n",
      );
    });
  });
  server.listen(socket);
}

const message = (p: Promise<unknown>) =>
  p.then(
    () => "started",
    (e: Error) => e.message,
  );

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-hss-"));
  socket = path.join(dir, "host.sock");
  skipped = 0;
  const real = Date.now.bind(Date);
  jest.spyOn(Date, "now").mockImplementation(() => real() + skipped);
});

afterEach(async () => {
  jest.restoreAllMocks();
  const s = server;
  server = undefined;
  if (s) await new Promise<void>((r) => s.close(() => r()));
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("issue 3606: a session host that is slow to start", () => {
  it("a host whose process is alive and listens after 25 s is connected to", async () => {
    const c = await ensureHost({
      socket,
      spawnHost: () => {
        skipped = 25_000;
        setTimeout(listen, 200);
        return { alive: () => true, failed: () => null };
      },
    });
    c.close();
  });

  it("a host that is alive but never listens is given up after 60 s", async () => {
    const said = message(
      ensureHost({
        socket,
        spawnHost: () => {
          setTimeout(() => (skipped = 61_000), 200);
          return { alive: () => true, failed: () => null };
        },
      }),
    );
    expect(await said).toBe("the terminal host did not start within 60s");
  });

  it("a host process that dies is reported at once, with its exit code and the log", async () => {
    const t0 = Date.now();
    const said = await message(
      ensureHost({
        socket,
        logHint: "/x/sessions-host.log",
        spawnHost: () =>
          hostStart(spawn(process.execPath, ["-e", "process.exit(3)"])),
      }),
    );
    expect(said).toBe(
      "the terminal host stopped while starting (exit code 3): see /x/sessions-host.log",
    );
    expect(Date.now() - t0).toBeLessThan(10_000);
  });

  it("a host process that can't be started at all is reported at once", async () => {
    const said = await message(
      ensureHost({
        socket,
        spawnHost: () => hostStart(spawn(path.join(dir, "no-such-program"))),
      }),
    );
    expect(said).toMatch(/^the terminal host stopped while starting \(.*ENOENT/);
  });

  it("a host that ends with code 0, because another one is starting, is not an error", async () => {
    const c = await ensureHost({
      socket,
      spawnHost: () => {
        const child = spawn(process.execPath, ["-e", ""]);
        child.once("exit", () => setTimeout(listen, 300));
        return hostStart(child);
      },
    });
    c.close();
  });

  it("without a process to watch, the wait stays 15 s", async () => {
    const said = message(
      ensureHost({
        socket,
        spawnHost: () => void setTimeout(() => (skipped = 16_000), 200),
      }),
    );
    expect(await said).toBe("the terminal host did not start within 15s");
  });
});
