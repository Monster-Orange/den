import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { connectHost, type HostClient } from "../../../src/sessions/client.js";
import { SessionHost } from "../../../src/sessions/host.js";
import { hostCheck } from "../../../src/sessions/host-refresh.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { scriptedFactory } from "./helpers/fake-pty.js";

const tmps: string[] = [];
const hosts: SessionHost[] = [];
const clients: HostClient[] = [];
afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  for (const h of hosts.splice(0)) await h.close();
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

const dir = () => {
  const d = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "den-2984h-")),
  );
  tmps.push(d);
  return d;
};

const runs = (node?: string | null) => ({
  den: "0.4.116",
  code: "sha256:aa",
  pty: null,
  ...(node !== undefined ? { node } : {}),
});
const inst = (node: string | null) => ({
  den: "0.4.116",
  code: "sha256:aa",
  pty: null,
  node,
});

function nodes() {
  const root = dir();
  const make = (rel: string) => {
    const p = path.join(root, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, "#!/bin/sh\n", { mode: 0o755 });
    return p;
  };
  return {
    old: make("homebrew/Cellar/node/26.12.0/bin/node"),
    next: make("homebrew/Cellar/node/26.15.0/bin/node"),
    root,
  };
}

describe("the session host restarts onto a node that is there (issue 2984)", () => {
  it("a host whose node binary is gone needs a restart, named as the node", () => {
    const n = nodes();
    const need = hostCheck(runs(n.old), inst(n.next));
    expect(need).toMatchObject({ restart: "node" });
    fs.rmSync(n.old);
    expect(hostCheck(runs(n.old), inst(n.next))).toMatchObject({
      restart: "node",
    });
  });

  it("a host on an older versioned node than the installed one needs a restart", () => {
    const n = nodes();
    expect(hostCheck(runs(n.old), inst(n.next))?.restart).toBe("node");
  });

  it("a host on the node that is installed needs nothing", () => {
    const n = nodes();
    expect(hostCheck(runs(n.next), inst(n.next))).toBeNull();
  });

  it("an older host that does not say its node, or no node known, needs nothing for it", () => {
    const n = nodes();
    expect(hostCheck(runs(), inst(n.next))).toBeNull();
    expect(hostCheck(runs(n.old), inst(null))).toBeNull();
  });
});

describe("the host says which node it runs", () => {
  it("hello carries the node binary the host is running", async () => {
    const d = dir();
    const { factory } = scriptedFactory();
    const h = new SessionHost({
      stateDir: d,
      pty: () => ({ available: true, factory }),
      flushMs: 0,
      log: () => undefined,
    });
    hosts.push(h);
    expect(await h.listen()).toBe("listening");
    const c = await connectHost(sessionPaths(d).socket);
    clients.push(c);
    expect(c.hostNode).toBe(process.execPath);
  });
});
