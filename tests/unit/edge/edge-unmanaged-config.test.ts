import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import {
  hasEdgeBlock,
  readEdgeConfig,
  readStackEdge,
  readUnmanagedEdge,
} from "../../../src/edge/config.js";
import { tempDirs } from "../../temp-dirs";

const makeTemp = tempDirs();

function root(team: string, user?: string): string {
  const dir = makeTemp("edge-unmanaged-");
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
});

describe("edge.managed: false in config/local/user.yml (this machine's own file)", () => {
  const committed = [
    "brand:",
    "  name: Second Den",
    "edge:",
    "  org: acme",
    "  domain: acme.localhost",
    "  aliases: [acme.test]",
    "",
  ].join("\n");
  const local = (extra: string) =>
    `edge:\n  managed: false\n  org: shop\n  state_dir: /srv/shop/edge\n${extra}`;

  it("shares the edge the user file names, though the committed config says nothing about sharing", () => {
    const r = root(committed, local(""));
    expect(hasEdgeBlock(r)).toBe(false);
    expect(readUnmanagedEdge(r)).toEqual({
      org: "shop",
      stateDir: "/srv/shop/edge",
      hosts: ["second-den.acme.localhost", "second-den.acme.test"],
    });
    expect(() => readEdgeConfig(r)).toThrow(/edge\.managed is false/);
    expect(readStackEdge(r)).toMatchObject({
      org: "shop",
      stateDir: "/srv/shop/edge",
      managed: false,
    });
  });

  it("wins over a committed edge that runs its own: the same Den on another machine, with no user file, runs its own edge", () => {
    expect(hasEdgeBlock(root(committed, local("")))).toBe(false);
    const other = root(committed);
    expect(hasEdgeBlock(other)).toBe(true);
    expect(readUnmanagedEdge(other)).toBeNull();
    expect(readEdgeConfig(other).org).toBe("acme");
  });

  it("takes org from the committed config when the user file leaves it out, but state_dir is always the user file's", () => {
    const r = root(committed, "edge:\n  managed: false\n  state_dir: /srv/x\n");
    expect(readUnmanagedEdge(r)).toMatchObject({
      org: "acme",
      stateDir: "/srv/x",
    });
  });

  it("without org and state_dir it is refused, with a message that names the user file", () => {
    for (const user of [
      "edge:\n  managed: false\n  org: shop\n",
      "edge:\n  managed: false\n  state_dir: /srv/x\n",
    ]) {
      const bare = root(
        "brand:\n  name: Second Den\nedge:\n  domain: acme.localhost\n",
        user,
      );
      expect(() => readUnmanagedEdge(bare)).toThrow(
        /config\/local\/user\.yml needs edge\.org and edge\.state_dir/,
      );
      expect(() => hasEdgeBlock(bare)).toThrow(/user\.yml/);
    }
    expect(() =>
      readUnmanagedEdge(root("brand:\n  name: Second Den\n", local(""))),
    ).toThrow(/still needs edge\.org and edge\.domain/);
  });

  it("refuses an empty or blank state_dir, as it does a missing one", () => {
    for (const dir of ['""', '"  "', "", "7"])
      expect(() =>
        readUnmanagedEdge(
          root(
            committed,
            `edge:\n  managed: false\n  org: shop\n  state_dir: ${dir}\n`,
          ),
        ),
      ).toThrow(/config\/local\/user\.yml needs edge\.org and edge\.state_dir/);
  });

  it("uses the user file's aliases for this Den's own host names too, as its stacks do", () => {
    for (const r of [
      root(committed, local("  aliases: [shop.test]\n")),
      root(unmanaged, "edge:\n  aliases: [shop.test]\n"),
    ]) {
      expect(readStackEdge(r).aliases).toEqual(["shop.test"]);
      expect(readUnmanagedEdge(r)!.hosts).toEqual([
        "second-den.acme.localhost",
        "second-den.shop.test",
      ]);
    }
  });

  it("only turns sharing on: managed: true, or nothing, leaves a committed managed: false alone", () => {
    for (const user of [
      "edge:\n  managed: true\n",
      "edge:\n  aliases: [x.test]\n",
      "web:\n  port: 7000\n",
    ]) {
      const r = root(unmanaged, user);
      expect(hasEdgeBlock(r)).toBe(false);
      expect(readUnmanagedEdge(r)).toMatchObject({
        org: "acme",
        stateDir: "/srv/other-den/edge",
      });
    }
  });

  it("a user file that says nothing about the edge changes nothing", () => {
    const r = root(committed, "web:\n  port: 7000\n");
    expect(hasEdgeBlock(r)).toBe(true);
    expect(readUnmanagedEdge(r)).toBeNull();
  });

  it("managed must be true or false there too", () => {
    expect(() =>
      readUnmanagedEdge(root(committed, 'edge:\n  managed: "no"\n')),
    ).toThrow(/edge\.managed must be true or false/);
  });
});
