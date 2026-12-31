import { afterAll, describe, expect, it } from "@jest/globals";
import * as net from "net";
import type { AddressInfo } from "net";
import { ownPorts } from "@monster-orange/den/pw-guard";
import {
  type FrameServer,
  freePort,
  removeFrameTmp,
  startFrameServer,
} from "./helpers/error-frame-server.js";

let s: FrameServer | null = null;

afterAll(async () => {
  await s?.stop();
  removeFrameTmp(s);
});

describe("issue 191: the frame server's port is the run's own", () => {
  it("counts once the server answers, and again after a restart", async () => {
    s = await startFrameServer({ prefix: "den-frame-own-" });
    expect(ownPorts().has(s.port)).toBe(true);
    await s.stop();
    await s.start();
    expect(ownPorts().has(s.port)).toBe(true);
  }, 90_000);

  it("a port taken before the server gets it: it starts on another one", async () => {
    const other = net.createServer((c) => c.destroy());
    await new Promise<void>((r) => other.listen(0, "127.0.0.1", r));
    const taken = (other.address() as AddressInfo).port;
    const picks = [taken];
    let f: FrameServer | null = null;
    try {
      f = await startFrameServer({
        prefix: "den-frame-taken-",
        pickPort: async () => picks.shift() ?? freePort(),
      });
      expect(f.port).not.toBe(taken);
      expect((await f.req("GET", "/api/server-info")).status).toBe(200);
      expect(ownPorts().has(f.port)).toBe(true);
    } finally {
      await f?.stop();
      removeFrameTmp(f);
      await new Promise<void>((r) => other.close(() => r()));
    }
  }, 90_000);
});
