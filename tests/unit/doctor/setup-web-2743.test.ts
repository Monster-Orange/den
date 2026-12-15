import { describe, expect, it } from "@jest/globals";
import { spawn } from "child_process";
import * as net from "net";
import {
  runSetupWeb,
  type PortHolder,
  type SetupWebIo,
} from "../../../src/doctor/setup-web.js";
import { portHolder } from "../../../src/doctor/setup-web-host.js";

function fake(
  holder: PortHolder,
  over: { gate?: boolean; starts?: boolean; address?: string | null } = {},
) {
  const lines: string[] = [];
  let started = 0;
  const io: SetupWebIo = {
    port: 7790,
    holder: async () => holder,
    secretsGate: () => over.gate ?? true,
    start: async () => {
      started++;
      return over.starts ?? true;
    },
    address:
      over.address === undefined ? "https://acme.example.test" : over.address,
    log: (l) => lines.push(l),
  };
  return { io, lines, starts: () => started, text: () => lines.join("\n") };
}

describe("setup starts the web server (#2743)", () => {
  it("starts it on a free port and prints both URLs", async () => {
    const f = fake({ kind: "free" });
    expect(await runSetupWeb(f.io)).toBe("started");
    expect(f.starts()).toBe(1);
    expect(f.text()).toContain("https://acme.example.test");
    expect(f.text()).toContain("http://localhost:7790");
  });

  it("leaves this Den's running server as it is", async () => {
    const f = fake({ kind: "ours" });
    expect(await runSetupWeb(f.io)).toBe("running");
    expect(f.starts()).toBe(0);
    expect(f.text()).toContain("http://localhost:7790");
  });

  it("names the port and the program holding it, and starts nothing", async () => {
    const f = fake({ kind: "other", program: "python3 (pid 41)" });
    expect(await runSetupWeb(f.io)).toBe("port_taken");
    expect(f.starts()).toBe(0);
    expect(f.text()).toContain("7790");
    expect(f.text()).toContain("python3 (pid 41)");
    expect(f.text()).not.toContain("--port");
  });

  it("does not start when required secrets are not ready", async () => {
    const f = fake({ kind: "free" }, { gate: false });
    expect(await runSetupWeb(f.io)).toBe("secrets");
    expect(f.starts()).toBe(0);
  });

  it("says it failed when health never answers", async () => {
    const f = fake({ kind: "free" }, { starts: false });
    expect(await runSetupWeb(f.io)).toBe("failed");
    expect(f.text()).not.toContain("https://acme.example.test");
  });

  it("finds a real program on a port, and leaves it running", async () => {
    const port = await new Promise<number>((resolve) => {
      const s = net.createServer().listen(0, "127.0.0.1", () => {
        const at = (s.address() as net.AddressInfo).port;
        s.close(() => resolve(at));
      });
    });
    expect(await portHolder(port)).toEqual({ kind: "free" });
    const other = spawn(process.execPath, [
      "-e",
      `require("net").createServer((c) => c.end()).listen(${port}, "127.0.0.1", () => console.log("up"))`,
    ]);
    try {
      await new Promise((resolve) => other.stdout.once("data", resolve));
      const held = await portHolder(port);
      expect(held.kind).toBe("other");
      expect((held as { program: string }).program).toContain(
        `pid ${other.pid}`,
      );
      expect(other.exitCode).toBeNull();
    } finally {
      other.kill();
    }
  });
});
