import { describe, expect, it } from "@jest/globals";
import { EventEmitter } from "events";
import {
  refreshSessionHost,
  type RefreshDeps,
} from "../../../src/sessions/host-refresh.js";
import type { HostClient } from "../../../src/sessions/client.js";

function fakeClient(over: Record<string, unknown> = {}): HostClient {
  const e = new EventEmitter() as unknown as Record<string, unknown>;
  Object.assign(e, {
    hostPid: 11,
    hostDen: "0.4.116",
    hostCode: "sha256:aa",
    hostPty: null,
    hostNode: "/gone/Cellar/node/26.12.0/bin/node",
    list: async () => [],
    shutdown: async () => {
      (e as unknown as EventEmitter).emit("close");
    },
    close: () => undefined,
    adopt: async () => undefined,
    ...over,
  });
  return e as unknown as HostClient;
}

describe("a session host restart re-registers its login item (issue 2984)", () => {
  it("after the old host stops and before the new one is connected, only when it restarts", async () => {
    const steps: string[] = [];
    let back = false;
    const d: RefreshDeps = {
      connectExisting: async () => fakeClient(),
      connect: async () => {
        steps.push("connect");
        back = true;
        return fakeClient({ hostPid: 22, hostNode: process.execPath });
      },
      socket: "/nonexistent/host.sock",
      installed: () => ({
        den: "0.4.116",
        code: "sha256:aa",
        pty: null,
        node: process.execPath,
      }),
      running: async () => [],
      busy: async () => [],
      waitMs: 0,
      resume: async () => undefined,
      log: () => undefined,
      reregister: async () => {
        steps.push(back ? "reregister-late" : "reregister");
      },
    };
    const r = await refreshSessionHost(d);
    expect(r.did).toBe("restarted");
    expect(steps).toEqual(["reregister", "connect"]);
  });

  it("a host that needs nothing is not re-registered", async () => {
    let called = 0;
    const d: RefreshDeps = {
      connectExisting: async () => fakeClient({ hostNode: process.execPath }),
      connect: async () => fakeClient(),
      socket: "/nonexistent/host.sock",
      installed: () => ({
        den: "0.4.116",
        code: "sha256:aa",
        pty: null,
        node: process.execPath,
      }),
      running: async () => [],
      busy: async () => [],
      waitMs: 0,
      resume: async () => undefined,
      log: () => undefined,
      reregister: async () => {
        called += 1;
      },
    };
    expect((await refreshSessionHost(d)).did).toBe("current");
    expect(called).toBe(0);
  });
});
