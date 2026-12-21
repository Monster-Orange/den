import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as yaml from "yaml";
import { readEdgeConfig } from "../../../src/edge/config.js";
import { renderEdgeCompose } from "../../../src/edge/render.js";
import {
  edgeSpecChanges,
  parseEdgeInspect,
  renderedEdgeSpec,
} from "../../../src/edge/spec.js";
import { publishedBeyondLoopback } from "../../../src/edge/exposure.js";
import { assertEdgePorts } from "../../../src/edge/runtime.js";
import { edgeAddressRow } from "../../../src/doctor/doctor-edge-addresses.js";
import {
  checkSettingChange,
  runSettingChange,
  type SettingChangeDeps,
} from "../../../src/ui/cli/setting-change.js";
import type { DenConfig } from "../../../src/shared/den-config.js";
import type { EdgeConfig } from "../../../src/edge/types.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});
function tmp(): string {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "e1808-")));
  dirs.push(d);
  return d;
}

const TEAM = "edge:\n  org: acme\n  domain: acme.localhost\n";
function root(user?: string): string {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, "config", "local"), { recursive: true });
  fs.writeFileSync(path.join(dir, "config", "den.yml"), TEAM);
  if (user)
    fs.writeFileSync(path.join(dir, "config", "local", "user.yml"), user);
  return dir;
}
const cfgWith = (list?: string) =>
  readEdgeConfig(
    root(
      list === undefined ? undefined : `edge:\n  publish_addresses: ${list}\n`,
    ),
  );
const published = (cfg: EdgeConfig) =>
  yaml.parse(renderEdgeCompose(cfg)).services.edge.ports;

describe("edge.publish_addresses: rendering (issue 1808)", () => {
  it("unset: the mappings are today's", () => {
    const cfg = cfgWith();
    expect(cfg.publishAddresses).toBeUndefined();
    expect(published(cfg)).toEqual(["80:80", "443:443"]);
  });

  it("one address: one mapping per port", () => {
    expect(published(cfgWith("[127.0.0.1]"))).toEqual([
      "127.0.0.1:80:80",
      "127.0.0.1:443:443",
    ]);
  });

  it("two addresses: one mapping per address and port, no repeats", () => {
    expect(published(cfgWith("[127.0.0.1, 100.64.0.5, 127.0.0.1]"))).toEqual([
      "127.0.0.1:80:80",
      "127.0.0.1:443:443",
      "100.64.0.5:80:80",
      "100.64.0.5:443:443",
    ]);
  });

  it("an IPv6 address is written in brackets, in its short form", () => {
    expect(published(cfgWith('["[0:0:0:0:0:0:0:1]"]'))).toEqual([
      "[::1]:80:80",
      "[::1]:443:443",
    ]);
  });

  it.each([
    ['["localhost"]'],
    ['["::1"]'],
    ['["[127.0.0.1]"]'],
    ['["127.0.0.1:80"]'],
    ['["[fe80::1%en0]"]'],
    ['["10.0.0.0/8"]'],
    ["[]"],
    ["127.0.0.1"],
    ["[5]"],
  ])("refuses %s and names the setting", (list) => {
    expect(() => cfgWith(list)).toThrow(/edge\.publish_addresses/);
  });
});

function inspect(cfg: EdgeConfig, binds: (port: string) => unknown) {
  const s = renderedEdgeSpec(cfg, "/e");
  return parseEdgeInspect(
    JSON.stringify([
      {
        Id: "c1",
        State: { Status: "running" },
        Config: { Image: cfg.image, Cmd: s.command },
        HostConfig: {
          PortBindings: Object.fromEntries(
            Object.keys(s.ports).map((p) => [`${p}/tcp`, binds(p)]),
          ),
        },
        Mounts: Object.entries(s.mounts).map(([Destination, Source]) => ({
          Destination,
          Source,
        })),
        NetworkSettings: {
          Networks: Object.fromEntries(s.networks.map((n) => [n, {}])),
        },
      },
    ]),
  )!;
}
const portChanges = (running: ReturnType<typeof inspect>, cfg: EdgeConfig) =>
  edgeSpecChanges(running.spec, renderedEdgeSpec(cfg, "/e"))
    .map((c) => c.field)
    .filter((f) => f.startsWith("port "));

describe("edge.publish_addresses: a running edge is recreated when it differs", () => {
  const every = (p: string) => [{ HostIp: "", HostPort: p }];

  it("unset, running on every address: no change", () => {
    const cfg = cfgWith();
    expect(portChanges(inspect(cfg, every), cfg)).toEqual([]);
  });

  it("set, running on every address: both ports change", () => {
    const running = inspect(cfgWith(), every);
    expect(portChanges(running, cfgWith("[127.0.0.1]"))).toEqual([
      "port 443",
      "port 80",
    ]);
  });

  it("set, running as set (any order): no change", () => {
    const cfg = cfgWith('[127.0.0.1, "[::1]"]');
    const running = inspect(cfg, (p) => [
      { HostIp: "::1", HostPort: p },
      { HostIp: "127.0.0.1", HostPort: p },
    ]);
    expect(portChanges(running, cfg)).toEqual([]);
  });

  it("an explicit 0.0.0.0 is not the unset default", () => {
    const cfg = cfgWith("[0.0.0.0]");
    const running = inspect(cfg, (p) => [{ HostIp: "0.0.0.0", HostPort: p }]);
    expect(portChanges(running, cfg)).toEqual([]);
    expect(portChanges(running, cfgWith())).toEqual(["port 443", "port 80"]);
  });
});

describe("edge.publish_addresses: edge up checks the machine", () => {
  const check = (over: object) => ({
    state: () => "missing" as const,
    owner: () => null,
    hasAddress: async () => true,
    takenOn: async () => false,
    inUse: async () => true,
    ...over,
  });

  it("an address that isn't on the machine is refused by code, before Docker", async () => {
    await expect(
      assertEdgePorts(
        cfgWith("[127.0.0.1, 192.0.2.9]"),
        check({ hasAddress: async (a: string) => a !== "192.0.2.9" }),
      ),
    ).rejects.toMatchObject({
      code: "edge_publish_address_absent",
      address: "192.0.2.9",
    });
  });

  it("is refused even while the edge runs", async () => {
    await expect(
      assertEdgePorts(
        cfgWith("[192.0.2.9]"),
        check({
          state: () => "running" as const,
          hasAddress: async () => false,
        }),
      ),
    ).rejects.toMatchObject({ code: "edge_publish_address_absent" });
  });

  it("looks for a port in use on the chosen addresses only", async () => {
    await expect(
      assertEdgePorts(cfgWith("[127.0.0.1]"), check({})),
    ).resolves.toBeUndefined();
    await expect(
      assertEdgePorts(
        cfgWith("[127.0.0.1]"),
        check({
          takenOn: async (p: number, a: string) =>
            p === 443 && a === "127.0.0.1",
        }),
      ),
    ).rejects.toThrow(/443/);
  });

  it("really binds: loopback is here, a documentation address is not", async () => {
    const { addressOnThisMachine } =
      await import("../../../src/edge/port-pick.js");
    expect(await addressOnThisMachine("127.0.0.1")).toBe(true);
    expect(await addressOnThisMachine("192.0.2.9")).toBe(false);
  });
});

describe("edge.publish_addresses: exposure", () => {
  const on = (HostIp: string) => ({
    "443/tcp": [{ HostIp, HostPort: "443" }],
  });

  it("any address other than loopback is reachable from elsewhere", () => {
    expect(publishedBeyondLoopback(on("100.64.0.5"))).not.toBeNull();
    expect(publishedBeyondLoopback(on("fd7a::1"))).not.toBeNull();
    expect(publishedBeyondLoopback(on(""))).not.toBeNull();
    expect(publishedBeyondLoopback(on("0.0.0.0"))).not.toBeNull();
    expect(publishedBeyondLoopback(on("127.0.0.1"))).toBeNull();
    expect(publishedBeyondLoopback(on("::1"))).toBeNull();
    expect(publishedBeyondLoopback(null)).toBeNull();
  });
});

describe("edge.publish_addresses: doctor", () => {
  const bound = (...ips: string[]) => ({
    "80/tcp": ips.map((HostIp) => ({ HostIp, HostPort: "80" })),
    "443/tcp": ips.map((HostIp) => ({ HostIp, HostPort: "443" })),
  });

  it("names the addresses the running container publishes on", async () => {
    const r = await edgeAddressRow("acme-edge", async () =>
      bound("100.64.0.5", "::1"),
    );
    expect(r.check).toMatchObject({
      id: "edge:addresses",
      status: "ok",
      addresses: ["100.64.0.5", "::1"],
    });
    expect(r.lines.join("\n")).toContain("100.64.0.5:443");
    expect(r.lines.join("\n")).toContain("[::1]:443");
  });

  it("no running edge: no row", async () => {
    const r = await edgeAddressRow("acme-edge", async () => null);
    expect(r).toEqual({ lines: [] });
  });
});

describe("edge.publish_addresses: setting_change", () => {
  function deps(user: string): SettingChangeDeps {
    const dir = tmp();
    const userFile = path.join(dir, "user.yml");
    fs.writeFileSync(userFile, user);
    return {
      userFile,
      backupDir: path.join(dir, "backups"),
      denConfig: () => ({}) as DenConfig,
      audit: () => {},
      now: () => "2026-12-10T00:00:00.000Z",
    };
  }
  const ask = (value: unknown) => ({
    key: "edge.publish_addresses",
    value,
    reason: "one interface only",
  });
  const SET = "edge:\n  publish_addresses: [127.0.0.1, 100.64.0.5]\n";

  it("is a known key, written after Allow", () => {
    const d = deps("editor: code\n");
    expect(runSettingChange(d, ask(["127.0.0.1"])).ok).toBe(true);
    expect(yaml.parse(fs.readFileSync(d.userFile, "utf-8")).edge).toEqual({
      publish_addresses: ["127.0.0.1"],
    });
  });

  it("a bad entry is refused before anything is held", () => {
    expect(checkSettingChange(deps(""), ask(["localhost"])).ok).toBe(false);
  });

  it.each([
    ["", ["127.0.0.1"], false],
    [SET, ["127.0.0.1"], false],
    [SET, ["127.0.0.1", "10.0.0.9"], true],
    [SET, null, true],
  ])("from %j to %j widens: %s", (user, value, widens) => {
    const c = checkSettingChange(deps(user), ask(value));
    expect(c).toMatchObject({ ok: true, kind: { widens } });
  });
});
