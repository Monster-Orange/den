import { afterAll, describe, expect, it, jest } from "@jest/globals";

jest.mock("child_process");

import { ROOT } from "../cli/helpers/doctor-root.js";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  addressLines,
  doctorRows,
  oldPinsLines,
  projectMcpLines,
  strategyCheck,
  whereCheck,
  type DoctorRow,
} from "../../../src/doctor/doctor-command.js";
import { pushContactLines } from "../../../src/doctor/doctor-push-contact.js";
import { sessionHostLines } from "../../../src/doctor/doctor-signin-host.js";
import {
  doctorAddressLines,
  type AddressState,
} from "../../../src/edge/address-check.js";
import { whereRows, type WhereDeps } from "../../../src/doctor/doctor-where.js";
import {
  tokenStatusLine,
  type TokenStatus,
} from "../../../src/shared/agents/signin-token.js";
import { hostModuleLines, ptyLines } from "../../../src/doctor/doctor-ptys.js";
import { heldLines } from "../../../src/doctor/doctor-hub-held.js";
import { previousHubLines } from "../../../src/doctor/doctor-hub-previous.js";
import { skillPackLines } from "../../../src/doctor/doctor-skill-packs.js";
import { readSkillPacksConfig } from "../../../src/projects/skill-packs/launch.js";
import { readPacks } from "../../../src/projects/skill-packs/pin.js";
import { DEFAULT_TRAEFIK_IMAGE, edgeImageCheck } from "../../../src/edge/render.js";
import type { OnboardCheck } from "../../../src/doctor/doctor-onboard.js";

const dirs: string[] = [];
const tmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-codes-"));
  dirs.push(d);
  return d;
};
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
  fs.rmSync(ROOT, { recursive: true, force: true });
});

function dist(config: string): NodeJS.ProcessEnv {
  fs.writeFileSync(path.join(ROOT, "config", "den.yml"), config);
  return { PATH: "/usr/bin:/bin" };
}

const HTTPS = "https://den.example.test";
const LOOP = "https://acme.localhost";
const ALIAS = "https://acme.internal";

const state = (o: Partial<AddressState> = {}): AddressState => ({
  checkedAt: "2026-01-02T10:00:00Z",
  wanted: HTTPS,
  wantedAnswer: "unknown",
  direct: "http://localhost:7777",
  directOk: true,
  address: null,
  port: null,
  owner: null,
  answeredAs: null,
  routes: null,
  routeKind: null,
  ...o,
});
const words = { lang: "en" as const, title: "Den", cli: "den" };

const row = (o: Partial<DoctorRow> = {}): DoctorRow => ({
  kind: "secrets",
  selected: "none",
  implicit: false,
  available: true,
  problem: false,
  warnings: [],
  ...o,
});
const tlsRow = (config: string) =>
  doctorRows(dist(config)).find((r) => r.kind === "tls")!;
const edgeTls = (image: string) =>
  tlsRow(
    `environments: [local]\nedge:\n  org: acme\n  domain: acme.localhost\n  tls: none\n  image: "${image}"\n`,
  );

const whereBase = (over: Partial<WhereDeps> = {}): WhereDeps => ({
  cli: "acme",
  platform: "darwin",
  server: async () => ({ launchd: "Background" }),
  host: async () => ({ launchd: "Background" }),
  service: () => ({
    state: "loaded",
    mode: "always",
    plist: "/x.plist",
    domain: "system",
  }),
  ...over,
});
const whereOf = async (
  what: string,
  over: Partial<WhereDeps>,
): Promise<OnboardCheck> => {
  const r = (await whereRows(whereBase(over))).find((x) => x.what === what);
  if (!r) throw new Error(`no ${what} row`);
  return whereCheck(r);
};
const token = (o: Partial<TokenStatus>): TokenStatus => ({
  mode: "token",
  configured: true,
  setAt: "2026-01-01T00:00:00Z",
  ageDays: 1,
  old: false,
  warnDays: 300,
  store: "file",
  stored: true,
  ...o,
});
const signIn = (o: Partial<TokenStatus>) =>
  whereOf("agent sign-in", { signIn: async () => token(o) });
const pick = (picked: boolean) =>
  whereOf("agent sign-in", {
    signInPicks: async () => [
      {
        runtime: "den-claude",
        vendor: "acme",
        count: 2,
        picked: picked ? { id: "a", label: "first" } : null,
        misses: [{ id: "b", label: "second", reason: "no token" }],
      },
    ],
  });

const settings = { warnAbove: 100, machineWarnPercent: 90 };
const roomy = () => ({ inUse: 40, max: 511 });
const full = () => ({ inUse: 500, max: 511 });
const ptys = (
  open: number | null,
  machine: () => { inUse: number; max: number } | null,
) =>
  ptyLines("Den", {
    open: async () => open,
    settings: () => settings,
    machine,
  });

const stale = {
  host: async () => ({ den: "1", code: "a", pty: null }),
  installed: () => ({ den: "2", code: "b", pty: null }),
};
const SINCE = "2026-11-20T15:04:00.000Z";
const waiting = {
  state: "waiting" as const,
  startedAt: SINCE,
  waitSeconds: 900,
  pid: process.pid,
  why: "code changed",
  by: "start" as const,
};

const now = Date.parse("2026-01-02T10:00:00Z");
const item = (at: string, reason?: string) => ({
  created_at: at,
  ...(reason ? { held_reason: reason } : {}),
});

const OLD_HUB = "https://hub-one.example.test";
const NEW_HUB = "https://hub-two.example.test";
const bound = { url: NEW_HUB, origin: NEW_HUB, at: "t" };
const hubPrev = (o: Partial<Parameters<typeof previousHubLines>[0]>) =>
  previousHubLines({
    current: NEW_HUB,
    bound,
    previous: [],
    unrevoked: [],
    ...o,
  });
const archived = {
  stamp: "s",
  dir: "/state/hub/previous/s",
  from: { url: OLD_HUB, origin: OLD_HUB, at: "t0" },
  to: { url: NEW_HUB },
  at: "2026-11-20T10:00:00.000Z",
  projects: ["web"],
};

const OWNERS: Record<string, string[]> = { shop: ["alpha"] };
const projectsOf = (i: string) => OWNERS[i.split("/")[0]!] ?? [];
const pins = (list: string[]) =>
  oldPinsLines("Den", () => ({ shell: { pins: list } }), projectsOf).check!;

const PACKS_DIR = path.resolve(__dirname, "../../../skill-packs");
const packs = readPacks(PACKS_DIR);
const packRun = (over: Parameters<typeof skillPackLines>[1] = {}) =>
  skillPackLines("Den", {
    packsDir: PACKS_DIR,
    install: () => readSkillPacksConfig(undefined, undefined, packs),
    agents: () => [],
    claudeConfigDir: tmp(),
    ...over,
  }).checks;
const packCheck = (
  prefix: string,
  over: Parameters<typeof skillPackLines>[1] = {},
) => packRun(over).find((c) => c.id.startsWith(prefix))!;
const changedPacks = () => {
  const d = tmp();
  fs.cpSync(PACKS_DIR, d, { recursive: true });
  const name = Object.keys(packs).sort()[0]!;
  const file = Object.keys(packs[name]!.files)[0]!;
  fs.appendFileSync(path.join(d, name, file), "x");
  return d;
};
const ownPluginDir = () => {
  const d = tmp();
  fs.mkdirSync(path.join(d, "plugins"));
  fs.writeFileSync(
    path.join(d, "plugins", "installed_plugins.json"),
    JSON.stringify({
      plugins: Object.fromEntries(
        Object.keys(packs).map((n) => [`${n}@somewhere`, [{}]]),
      ),
    }),
  );
  return d;
};

const mcp = (raw: unknown, set: boolean) =>
  projectMcpLines([{ ws: "north", raw }], () => set).checks[0]!;
const MCP_URL = "https://tracker.example.test/mcp";

type Case = [
  string,
  string,
  () => Promise<{ code?: string }> | { code?: string },
];

const CASES: Case[] = [
  [
    "push_contact",
    "no_subscriptions",
    () => pushContactLines(null, "Den", "den", 0).check,
  ],
  [
    "push_contact",
    "https_contact",
    () =>
      pushContactLines({ url: HTTPS, confirmed: true }, "Den", "den", 0).check,
  ],
  [
    "push_contact",
    "mailto_fallback",
    () => pushContactLines(null, "Den", "den", 1).check,
  ],
  [
    "signin_host",
    "no_address",
    () => sessionHostLines(null, false, "Den", "den").check,
  ],
  [
    "signin_host",
    "https_proven",
    () =>
      sessionHostLines({ url: HTTPS, confirmed: true }, true, "Den", "den")
        .check,
  ],
  [
    "signin_host",
    "https_not_answering",
    () =>
      sessionHostLines({ url: HTTPS, confirmed: true }, false, "Den", "den")
        .check,
  ],
  [
    "signin_host",
    "not_https",
    () =>
      sessionHostLines(
        { url: "http://den.example.test", confirmed: true },
        true,
        "Den",
        "den",
      ).check,
  ],
  [
    "address",
    "loopback_alias",
    () =>
      addressLines({ url: LOOP, confirmed: true }, "Den", "den", null, ALIAS)
        .check,
  ],
  [
    "address",
    "loopback",
    () => addressLines({ url: LOOP, confirmed: true }, "Den", "den").check,
  ],
  ["address", "not_set", () => addressLines(null, "Den", "den").check],
  [
    "address",
    "edge_unchecked",
    () =>
      addressLines({ url: HTTPS, confirmed: true }, "Den", "den", {
        state: state({ wantedAnswer: "nothing" }),
        edge: true,
      }).check,
  ],
  [
    "address",
    "confirmed",
    () => addressLines({ url: HTTPS, confirmed: true }, "Den", "den").check,
  ],
  [
    "address",
    "unconfirmed",
    () =>
      addressLines(
        { url: HTTPS, confirmed: false, from: "the edge" },
        "Den",
        "den",
      ).check,
  ],
  [
    "address_reaches",
    "not_running",
    () => doctorAddressLines(state({ directOk: false }), words),
  ],
  [
    "address_reaches",
    "is_this_den",
    () => doctorAddressLines(state({ wantedAnswer: "den" }), words),
  ],
  [
    "address_reaches",
    "not_reachable",
    () => doctorAddressLines(state({ wantedAnswer: "nothing" }), words),
  ],
  [
    "address_reaches",
    "port_held",
    () =>
      doctorAddressLines(
        state({
          wantedAnswer: "other",
          port: 80,
          answeredAs: "nginx",
          owner: {
            owner: "nginx",
            kind: "container",
            name: "proxy",
            denEdge: false,
          },
        }),
        words,
      ),
  ],
  [
    "address_reaches",
    "port_held",
    () =>
      doctorAddressLines(
        state({ wantedAnswer: "other", port: 80, answeredAs: "nginx" }),
        words,
      ),
  ],
  [
    "address_reaches",
    "port_held",
    () => doctorAddressLines(state({ wantedAnswer: "other", port: 80 }), words),
  ],
  [
    "strategy",
    "no_edge",
    () => strategyCheck(tlsRow("secrets:\n  provider: none\n")),
  ],
  [
    "strategy",
    "config_error",
    () =>
      strategyCheck(
        tlsRow("edge:\n  org: acme\n  domain: acme.localhost\n  tls: acme\n"),
      ),
  ],
  ["strategy", "available", () => strategyCheck(row())],
  ["strategy", "unavailable", () => strategyCheck(row({ available: false }))],
  [
    "strategy",
    "idle",
    () => strategyCheck(row({ available: false, idle: true })),
  ],
  [
    "where:runtime-sign-in",
    "runtime_no_sign_in",
    () =>
      whereOf("runtime sign-in", {
        noSignIn: () => [{ name: "Other CLI", agents: ["a1"] }],
      }),
  ],
  ["where:agent-sign-in", "account_picked", () => pick(true)],
  ["where:agent-sign-in", "no_account_token", () => pick(false)],
  [
    "where:agent-sign-in",
    "token_not_needed",
    () => signIn({ mode: "desktop", configured: false }),
  ],
  ["where:agent-sign-in", "token_missing", () => signIn({ configured: false })],
  [
    "where:agent-sign-in",
    "token_old",
    () => signIn({ old: true, ageDays: 400 }),
  ],
  ["where:agent-sign-in", "token_ok", () => signIn({})],
  [
    "where:service",
    "not_installed",
    () => whereOf("service", { service: () => null }),
  ],
  [
    "where:service",
    "not_loaded",
    () =>
      whereOf("service", {
        service: () => ({
          state: "not-loaded",
          mode: "always",
          plist: "/x.plist",
          domain: "system",
        }),
      }),
  ],
  ["where:service", "loaded_always", () => whereOf("service", {})],
  [
    "where:service",
    "loaded_login",
    () =>
      whereOf("service", {
        service: () => ({
          state: "loaded",
          mode: "login",
          plist: "/x.plist",
          domain: "gui/501",
        }),
      }),
  ],
  [
    "where:service",
    "load_unknown",
    () =>
      whereOf("service", {
        service: () => ({
          state: "unknown",
          mode: "always",
          plist: "/x.plist",
          domain: "system",
        }),
      }),
  ],
  [
    "terminal_host_module",
    "no_host",
    async () =>
      (await hostModuleLines("acme", { ...stale, host: async () => null }))
        .check,
  ],
  [
    "terminal_host_module",
    "current",
    async () =>
      (
        await hostModuleLines("acme", {
          ...stale,
          installed: () => ({ den: "1", code: "a", pty: null }),
        })
      ).check,
  ],
  [
    "terminal_host_module",
    "restart_when_idle",
    async () =>
      (
        await hostModuleLines("acme", {
          ...stale,
          refresh: () => waiting,
          zone: () => "UTC",
        })
      ).check,
  ],
  [
    "terminal_host_module",
    "restart_failed",
    async () =>
      (
        await hostModuleLines("acme", {
          ...stale,
          refresh: () => ({
            ...waiting,
            state: "failed" as const,
            why: "busy",
          }),
        })
      ).check,
  ],
  [
    "terminal_host_module",
    "restart_needed",
    async () =>
      (await hostModuleLines("acme", { ...stale, refresh: () => null })).check,
  ],
  ["terminal_host_ptys", "ok", async () => (await ptys(12, roomy)).check],
  [
    "terminal_host_ptys",
    "host_over_limit",
    async () => (await ptys(376, roomy)).check,
  ],
  [
    "terminal_host_ptys",
    "machine_near_limit",
    async () => (await ptys(3, full)).check,
  ],
  [
    "terminal_host_ptys",
    "host_over_and_machine_near",
    async () => (await ptys(376, full)).check,
  ],
  [
    "terminal_host_ptys",
    "host_unknown",
    async () => (await ptys(null, roomy)).check,
  ],
  [
    "terminal_host_ptys",
    "unknown",
    async () => (await ptys(null, () => null)).check,
  ],
  [
    "hub_held_comments",
    "none",
    () => heldLines("Den", null, { now, bellMinutes: 5 }).check,
  ],
  [
    "hub_held_comments",
    "held",
    () =>
      heldLines(
        "Den",
        { queue: { writer: [item("2026-01-02T09:58:00Z")] } },
        { now, bellMinutes: 5 },
      ).check,
  ],
  [
    "hub_held_comments",
    "held_late",
    () =>
      heldLines(
        "Den",
        { queue: { writer: [item("2026-01-02T09:00:00Z")] } },
        { now, bellMinutes: 5 },
      ).check,
  ],
  [
    "hub_held_comments",
    "typed_unanswered",
    () =>
      heldLines(
        "Den",
        { active: { helper: { ids: ["d"], typedAt: now - 60_000 } } },
        { now, bellMinutes: 5 },
      ).check,
  ],
  [
    "hub:previous",
    "leftover_state",
    () =>
      hubPrev({ bound: { url: OLD_HUB, origin: OLD_HUB, at: "t" } }).checks[0]!,
  ],
  [
    "hub:previous",
    "archived",
    () => hubPrev({ previous: [archived] }).checks[0]!,
  ],
  ["hub:previous", "none", () => hubPrev({}).checks[0]!],
  [
    "hub:unrevoked",
    "unrevoked",
    () =>
      hubPrev({
        unrevoked: [{ id: "u1", url: OLD_HUB, at: "t", why: "no answer" }],
      }).checks[1]!,
  ],
  ["hub:unrevoked", "none", () => hubPrev({}).checks[1]!],
  ["pins", "kept", () => pins(["gone/web"])],
  ["pins", "skipped", () => pins(["not a repo!"])],
  ["pins", "kept_and_skipped", () => pins(["gone/web", "not a repo!"])],
  ["skill-packs", "unreadable", () => packRun({ packsDir: tmp() })[0]!],
  ["skill-packs:pack", "pin_match", () => packCheck("skill-packs:pack:")],
  [
    "skill-packs:pack",
    "pin_mismatch",
    () => packCheck("skill-packs:pack:", { packsDir: changedPacks() }),
  ],
  ["skill-packs:copy", "den_copy", () => packCheck("skill-packs:copy:")],
  [
    "skill-packs:copy",
    "own_plugin",
    () => packCheck("skill-packs:copy:", { claudeConfigDir: ownPluginDir() }),
  ],
  [
    "skill-packs:off",
    "packs_off",
    () =>
      packCheck("skill-packs:off:", {
        agents: () => [
          { id: "a1", workspace: "w", persona: undefined, agent: "off" },
        ],
      }),
  ],
  [
    "skill-packs:off",
    "packs_off_unreadable",
    () =>
      packCheck("skill-packs:off:", {
        agents: () => [
          { id: "a1", workspace: "w", persona: 42, agent: undefined },
        ],
      }),
  ],
  [
    "mcp:server",
    "ok",
    () => mcp([{ name: "tracker", url: MCP_URL, bearer: "t" }], true),
  ],
  [
    "mcp:server",
    "bearer_unset",
    () => mcp([{ name: "tracker", url: MCP_URL, bearer: "t" }], false),
  ],
  [
    "mcp:server",
    "bad_entry",
    () => mcp([{ name: "bad", url: "http://far.example.test" }], true),
  ],
];

const PINNED: Record<string, string[]> = {
  push_contact: ["no_subscriptions", "https_contact", "mailto_fallback"],
  signin_host: [
    "no_address",
    "https_proven",
    "https_not_answering",
    "not_https",
  ],
  address: [
    "loopback_alias",
    "loopback",
    "not_set",
    "edge_unchecked",
    "confirmed",
    "unconfirmed",
  ],
  address_reaches: ["not_running", "is_this_den", "not_reachable", "port_held"],
  strategy: ["no_edge", "config_error", "available", "unavailable", "idle"],
  "where:runtime-sign-in": ["runtime_no_sign_in"],
  "where:agent-sign-in": [
    "account_picked",
    "no_account_token",
    "token_not_needed",
    "token_missing",
    "token_old",
    "token_ok",
  ],
  "where:service": [
    "not_installed",
    "not_loaded",
    "loaded_always",
    "loaded_login",
    "load_unknown",
  ],
  terminal_host_module: [
    "no_host",
    "current",
    "restart_when_idle",
    "restart_failed",
    "restart_needed",
  ],
  terminal_host_ptys: [
    "ok",
    "host_over_limit",
    "machine_near_limit",
    "host_over_and_machine_near",
    "host_unknown",
    "unknown",
  ],
  hub_held_comments: ["none", "held", "held_late", "typed_unanswered"],
  "hub:previous": ["leftover_state", "archived", "none"],
  "hub:unrevoked": ["unrevoked", "none"],
  pins: ["kept", "skipped", "kept_and_skipped"],
  "skill-packs": ["unreadable"],
  "skill-packs:pack": ["pin_match", "pin_mismatch"],
  "skill-packs:copy": ["den_copy", "own_plugin"],
  "skill-packs:off": ["packs_off", "packs_off_unreadable"],
  "mcp:server": ["ok", "bearer_unset", "bad_entry"],
};

describe("doctor check codes", () => {
  it.each(CASES)("%s gives %s", async (_check, code, run) => {
    expect((await run()).code).toBe(code);
  });

  it("the pinned codes are exactly the ones each check gives", async () => {
    const seen: Record<string, string[]> = {};
    for (const [check, , run] of CASES) {
      const code = (await run()).code ?? "";
      const list = (seen[check] ??= []);
      if (!list.includes(code)) list.push(code);
    }
    expect(seen).toEqual(PINNED);
    for (const list of Object.values(PINNED))
      for (const c of list) expect(c).toMatch(/^[a-z]+(_[a-z0-9]+)*$/);
  });

  it("a check keeps its id and status next to its code", () => {
    const c = pushContactLines(null, "Den", "den", 1).check;
    expect([c.id, c.status, c.code]).toEqual([
      "push_contact",
      "warn",
      "mailto_fallback",
    ]);
    expect(strategyCheck(row({ kind: "tls" })).id).toBe("strategy:tls");
    expect(addressLines(null, "Den", "den").check.status).toBe("fail");
  });
});

describe("doctor check facts", () => {
  it("push_contact names the contact kind and the contact on every branch", () => {
    const https = pushContactLines(
      { url: HTTPS, confirmed: true },
      "Den",
      "den",
      1,
    ).check;
    expect([https.contact, https.subject]).toEqual(["https", HTTPS]);
    for (const n of [0, 1, undefined]) {
      const c = pushContactLines(null, "Den", "den", n).check;
      expect(c.contact).toBe("mailto");
      expect(c.subject).toMatch(/^mailto:/);
    }
  });

  it("strategy:tls gives the edge image kind when it checks one", () => {
    expect(strategyCheck(edgeTls("traefik:v3.7.17")).edgeImage).toBe("v3");
    expect(strategyCheck(edgeTls("traefik:v2.11")).edgeImage).toBe("old_major");
    expect(strategyCheck(edgeTls("traefik:latest")).edgeImage).toBe("unknown");
    expect(
      strategyCheck(tlsRow("secrets:\n  provider: none\n")).edgeImage,
    ).toBeUndefined();
    expect(edgeImageCheck({ image: "traefik:v3.1" }).image).toBe("v3");
  });

  it("strategy:tls says whether the edge log carries request ids, and Den's default image", () => {
    for (const image of ["traefik:v2.11", "traefik:latest"]) {
      const c = strategyCheck(edgeTls(image));
      expect([c.requestIdsInLog, c.defaultImage]).toEqual([
        false,
        DEFAULT_TRAEFIK_IMAGE,
      ]);
    }
    const v3 = strategyCheck(edgeTls("traefik:v3.7.17"));
    expect([v3.requestIdsInLog, v3.defaultImage]).toEqual([
      true,
      DEFAULT_TRAEFIK_IMAGE,
    ]);
    expect(edgeImageCheck({ image: "traefik:v2.11" })).toMatchObject({
      requestIdsInLog: false,
      defaultImage: DEFAULT_TRAEFIK_IMAGE,
    });
  });

  it("address_reaches port_held names who holds the port", () => {
    const held = (o: Partial<AddressState>) =>
      doctorAddressLines(
        state({ wantedAnswer: "other", port: 80, ...o }),
        words,
      ).holder;
    expect(
      held({
        answeredAs: "nginx",
        owner: {
          owner: "nginx",
          kind: "process",
          name: "4242",
          denEdge: false,
        },
      }),
    ).toEqual({ pid: 4242, name: "nginx" });
    expect(
      held({
        answeredAs: "traefik",
        owner: {
          owner: "traefik",
          kind: "container",
          name: "proxy",
          denEdge: false,
        },
      }),
    ).toEqual({ pid: null, name: "traefik" });
    expect(held({ answeredAs: "nginx" })).toEqual({ pid: null, name: "nginx" });
    expect(held({})).toEqual({ pid: null, name: null });
    expect(
      doctorAddressLines(state({ wantedAnswer: "den" }), words).holder,
    ).toBeUndefined();
    expect(
      doctorAddressLines(state({ wantedAnswer: "nothing" }), words).holder,
    ).toBeUndefined();
  });

  it("the sign-in token line carries its code", () => {
    expect(
      tokenStatusLine(token({ old: true, ageDays: 400 }), "acme").code,
    ).toBe("token_old");
    expect(
      tokenStatusLine(token({ credInKeychain: true }), "acme"),
    ).toMatchObject({ status: "warn", code: "token_ok" });
  });

  it("terminal_host_ptys gives the numbers its detail prints", async () => {
    expect((await ptys(376, full)).check.ptys).toEqual({
      host: 376,
      warnAbove: 100,
      machineUsed: 500,
      machineMax: 511,
    });
    expect((await ptys(null, () => null)).check.ptys).toEqual({
      host: null,
      warnAbove: 100,
      machineUsed: null,
      machineMax: null,
    });
  });

  it("hub_held_comments lists who holds what, with the count and reason", () => {
    const c = heldLines(
      "Den",
      {
        queue: {
          designer: [
            item("2026-01-02T09:44:00Z", "busy"),
            item("2026-01-02T09:50:00Z", "busy"),
          ],
          writer: [item("2026-01-02T09:58:00Z")],
          empty: [],
        },
      },
      { now, bellMinutes: 5 },
    ).check;
    expect(c.heldBy).toEqual([
      { agent: "designer", reason: "busy", count: 2 },
      { agent: "writer", reason: null, count: 1 },
    ]);
    expect(
      heldLines("Den", null, { now, bellMinutes: 5 }).check.heldBy,
    ).toEqual([]);
  });

  it("pins lists the kept and skipped names", () => {
    const c = pins(["shop", "gone/web", "not a repo!"]);
    expect([c.kept, c.skipped]).toEqual([["gone/web"], ['"not a repo!"']]);
    expect(pins(["gone/web"]).skipped).toEqual([]);
  });
});
