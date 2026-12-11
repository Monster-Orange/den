import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  hasEdgeBlock,
  readEdgeConfig,
  readSharedEdge,
  readUnmanagedEdge,
} from "../../../src/edge/config.js";

function root(team: string, user?: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "edge-unmanaged-"));
  fs.mkdirSync(path.join(dir, "config", "local"), { recursive: true });
  fs.writeFileSync(path.join(dir, "config", "den.yml"), team);
  if (user)
    fs.writeFileSync(path.join(dir, "config", "local", "user.yml"), user);
  return dir;
}
const block = [
  "brand:",
  "  name: Second Den",
  "edge:",
  "  org: acme",
  "  domain: acme.localhost",
  "  aliases: [acme.test]",
  "  state_dir: /srv/other-den/edge",
  "",
].join("\n");
const unmanaged = block + "  managed: false\n";

describe("edge.managed: false", () => {
  it("leaves no edge for any writer: hasEdgeBlock is false, and readEdgeConfig refuses with a plain reason", () => {
    const r = root(unmanaged);
    expect(hasEdgeBlock(r)).toBe(false);
    expect(() => readEdgeConfig(r)).toThrow(
      /edge\.managed is false: another Den runs this machine's edge, so this one never starts, stops or rewrites it/,
    );
  });

  it("still names the edge: its org, its state folder (to find its container) and this Den's host names", () => {
    expect(readUnmanagedEdge(root(unmanaged))).toEqual({
      org: "acme",
      stateDir: "/srv/other-den/edge",
      hosts: ["second-den.acme.localhost", "second-den.acme.test"],
    });
  });

  it("is off by default, and only false turns it off", () => {
    for (const team of [block, block + "  managed: true\n"]) {
      const r = root(team);
      expect([hasEdgeBlock(r), readEdgeConfig(r).org]).toEqual([true, "acme"]);
      expect(readUnmanagedEdge(r)).toBeNull();
    }
    expect(readUnmanagedEdge(root("environments: [local]\n"))).toBeNull();
    expect(() => readUnmanagedEdge(root(block + '  managed: "no"\n'))).toThrow(
      /edge\.managed must be true or false/,
    );
  });

  it("is the org config's to set: a user.yml managed: false is ignored", () => {
    const r = root(block, "edge:\n  managed: false\n");
    expect(hasEdgeBlock(r)).toBe(true);
    expect(readUnmanagedEdge(r)).toBeNull();
  });
});

describe("edge.managed: false, read for its stacks", () => {
  it("is the same edge as the one it never runs: org, domains, state folder, tls and ports", () => {
    const r = root(
      unmanaged + "  tls: none\n  http_port: 8080\n  networks: [apps]\n",
    );
    const shared = readSharedEdge(r)!;
    expect(shared.denName).toBe("second-den");
    expect(shared.edge).toMatchObject({
      org: "acme",
      domain: "acme.localhost",
      aliases: ["acme.test"],
      stateDir: "/srv/other-den/edge",
      tls: { strategy: "none" },
      ports: { http: 8080, https: 443 },
      networks: ["apps"],
    });
  });

  it("honours user.yml's aliases and state_dir, and DEN_EDGE_DIR, as the Den that runs an edge does", () => {
    const r = root(
      unmanaged,
      "edge:\n  aliases: [acme.example]\n  state_dir: /srv/user-edge\n",
    );
    expect(readSharedEdge(r)!.edge).toMatchObject({
      aliases: ["acme.example"],
      stateDir: "/srv/user-edge",
    });
    const saved = process.env.DEN_EDGE_DIR;
    process.env.DEN_EDGE_DIR = "/srv/env-edge";
    try {
      expect(readSharedEdge(r)!.edge.stateDir).toBe("/srv/env-edge");
    } finally {
      if (saved === undefined) delete process.env.DEN_EDGE_DIR;
      else process.env.DEN_EDGE_DIR = saved;
    }
  });

  it("is null for a Den that runs its own edge", () => {
    expect(readSharedEdge(root(block))).toBeNull();
    expect(readSharedEdge(root("environments: [local]\n"))).toBeNull();
  });
});
