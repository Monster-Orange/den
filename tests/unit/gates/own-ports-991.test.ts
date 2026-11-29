import { describe, expect, it } from "@jest/globals";
import * as net from "net";
import { boxOwnPort, ownPorts } from "@monster-orange/den/pw-guard";

const listen = (s: net.Server) =>
  new Promise<number>((r) =>
    s.listen(0, "127.0.0.1", () => r((s.address() as net.AddressInfo).port)),
  );
const close = (s: net.Server) => new Promise((r) => s.close(r));

describe("issue 991: a run's own ports", () => {
  it("counts a port while its server listens, and drops it when it closes", async () => {
    const s = net.createServer();
    const port = await listen(s);
    expect(ownPorts().has(port)).toBe(true);
    await close(s);
    expect(ownPorts().has(port)).toBe(false);
  });

  it("keeps a claimed port (a child server seen answering on it)", async () => {
    const s = net.createServer();
    const port = await listen(s);
    await close(s);
    boxOwnPort(port);
    expect(ownPorts().has(port)).toBe(true);
  });
});
