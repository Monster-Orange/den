import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { bindHub, readHubBinding } from "../../../src/hub-link/hub-binding.js";
import {
  followHubMove,
  hubChangeAtStart,
  isHubBellItem,
  type HubChangeDeps,
} from "../../../src/hub-link/hub-change.js";
import {
  markAgentsNotCovered,
  agentsNotCovered,
} from "../../../src/hub-link/hub-agent-grant.js";
import { readAgentHubToken } from "../../../src/hub-link/hub-agent-tokens.js";
import { NotificationStore } from "../../../src/notifications/notifications.js";
import type { HubConfig } from "../../../src/hub-link/hub.js";
import type { WorkspacesFile } from "../../../src/shared/types/index.js";

const OLD = "https://hub-old.example.test";
const NEW = "https://hub-new.example.net";
const TOKEN = "hubi_TESTONLY_2461";
const AGENT = "a1b2c3d4";

let dir: string;
let ws: WorkspacesFile;
let user: Record<string, unknown>;
let store: NotificationStore;
let sent: { url: string; auth: string | null; redirect?: string }[];
let clock: number;

const MINUTE = 60_000;

const reply = (status: number, body: unknown, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers });

interface World {
  current?: string;
  canonical?: string;
  whoami?: number;
  challenge?: number;
  newSide?: (nonce: string) => Response;
}

function fetchOf(w: World = {}): typeof fetch {
  return (async (input: string, init: RequestInit = {}) => {
    const u = new URL(input);
    sent.push({
      url: input,
      auth: new Headers(init.headers).get("authorization"),
      redirect: init.redirect,
    });
    const canonical = w.canonical ?? NEW;
    const current = w.current ?? OLD;
    const shake = { canonical_url: canonical, hub_id: "f".repeat(32) };
    const header = { "hub-canonical-url": canonical };
    if (u.origin === current) {
      if (u.pathname === "/connect/whoami")
        return reply(w.whoami ?? 200, { ...shake, install: "i1" }, header);
      if (u.pathname === "/api/install/move-challenge")
        return reply(w.challenge ?? 200, {
          nonce: "n0nce",
          answer: "the-answer",
          expires_at: "2026-12-10T10:05:00.000Z",
        });
      return reply(308, {}, { location: NEW + u.pathname });
    }
    if (u.pathname === "/.well-known/hub-move")
      return (
        w.newSide?.(u.searchParams.get("nonce") ?? "") ??
        reply(200, { answer: "the-answer" })
      );
    return reply(200, shake, header);
  }) as unknown as typeof fetch;
}

function deps(over: Partial<HubChangeDeps> = {}): HubChangeDeps {
  return {
    stateDir: () => dir,
    now: () => new Date(clock),
    readWorkspaces: () => structuredClone(ws),
    writeWorkspaces: (f) => void (ws = structuredClone(f)),
    bell: () => store,
    stopLoops: async () => undefined,
    audit: () => undefined,
    readToken: async () => TOKEN,
    revoke: async () => true,
    forget: async () => undefined,
    owns: () => true,
    config: () => {
      const hub = user.hub as { url: string };
      return {
        url: hub.url,
        tokenRef: null,
        tokenSource: { kind: "file", path: path.join(dir, "hub", "token") },
        tokenFrom: "hub.token",
      } as unknown as HubConfig;
    },
    readUser: () => structuredClone(user),
    writeUser: (u) => void (user = structuredClone(u)),
    ...over,
  };
}

const keys = () => store.list().map((n) => n.msg?.key);
const toNew = () => sent.filter((s) => new URL(s.url).origin !== OLD);

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "hub-follow-"));
  sent = [];
  clock = Date.parse("2026-12-10T10:00:00.000Z");
  store = new NotificationStore(dir);
  user = {
    hub: { url: OLD, mcp_url: `${OLD}/mcp`, token: "file:/x/token" },
    other: 1,
  };
  ws = {
    workspaces: {
      web: {
        name: "web",
        hub_project: {
          id: "proj_one1",
          slug: "w",
          hub: { origin: OLD, company: "one" },
        },
      },
      docs: { name: "docs" },
    },
  } as unknown as WorkspacesFile;
  bindHub({ ...deps(), stateDir: dir } as never, { url: OLD, company: "one" });
  fs.mkdirSync(path.join(dir, "hub", "agents"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "hub", "agents", `${AGENT}.json`),
    JSON.stringify({
      agentId: AGENT,
      agentName: "a",
      hubUrl: OLD,
      tokenId: "t1",
      token: "hubi_TESTONLY_agent",
      at: "2026-12-01T00:00:00.000Z",
    }),
  );
  markAgentsNotCovered(dir, OLD);
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("issue 2461: a proven move", () => {
  it("updates the config, keeps the token, and rings the bell once", async () => {
    expect(await followHubMove(deps(), { fetch: fetchOf() })).toBe("moved");
    expect(user).toEqual({
      hub: { url: NEW, mcp_url: `${NEW}/mcp`, token: "file:/x/token" },
      other: 1,
    });
    expect(toNew().map((s) => s.auth)).toEqual([null]);
    expect(toNew()[0].url).toBe(`${NEW}/.well-known/hub-move?nonce=n0nce`);
    expect(toNew()[0].redirect).toBe("error");
    await followHubMove(deps(), { fetch: fetchOf() });
    expect(keys()).toEqual(["bell.m.hubFollowed"]);
    expect(store.list()[0].msg?.vars).toEqual({ url: NEW });
    expect(isHubBellItem(store.list()[0])).toBe(true);
  });

  it("carries the binding, project links and agent tokens to the new name", async () => {
    await followHubMove(deps(), { fetch: fetchOf() });
    expect(readHubBinding(dir)).toMatchObject({
      url: NEW,
      origin: NEW,
      company: "one",
    });
    expect(
      (ws.workspaces.web as unknown as { hub_project: unknown }).hub_project,
    ).toEqual({
      id: "proj_one1",
      slug: "w",
      hub: { origin: NEW, company: "one" },
    });
    expect(readAgentHubToken(dir, AGENT)?.hubUrl).toBe(NEW);
    expect(agentsNotCovered(dir, NEW)).toBe(true);
    expect((await hubChangeAtStart(deps())).kind).toBe("same");
    expect(ws.workspaces.web).toHaveProperty("hub_project");
  });
});

describe("issue 2461: a person who switches Hubs mid-proof wins", () => {
  it("leaves their address, binding and bell alone", async () => {
    const THIRD = "https://hub-third.example.org";
    const fetch = fetchOf({
      newSide: () => {
        user = { ...user, hub: { url: THIRD, token: "file:/x/token" } };
        return reply(200, { answer: "the-answer" });
      },
    });
    expect(await followHubMove(deps(), { fetch })).toBe("same");
    expect((user.hub as { url: string }).url).toBe(THIRD);
    expect(readHubBinding(dir)?.origin).toBe(OLD);
    expect(readAgentHubToken(dir, AGENT)?.hubUrl).toBe(OLD);
    expect(keys()).toEqual([]);
  });
});

describe("issue 2461: anything unproven keeps the old address", () => {
  const refused: [string, World, string, number][] = [
    [
      "a look-alike with the same hub_id and no answer",
      { newSide: () => reply(404, {}) },
      "bell.m.hubFollowUnproven",
      1,
    ],
    [
      "a look-alike with another answer",
      { newSide: () => reply(200, { answer: "guess" }) },
      "bell.m.hubFollowUnproven",
      1,
    ],
    [
      "a new address that redirects the proof",
      { newSide: () => reply(308, {}, { location: `${OLD}/x` }) },
      "bell.m.hubFollowUnproven",
      1,
    ],
    [
      "a new address that doesn't answer",
      {
        newSide: () => {
          throw new TypeError("fetch failed");
        },
      },
      "bell.m.hubFollowUnproven",
      1,
    ],
    [
      "a plain http address",
      { canonical: "http://hub-new.example.net" },
      "bell.m.hubFollowBadAddress",
      0,
    ],
    [
      "an address that isn't a bare origin",
      { canonical: "https://u:p@hub-new.example.net/x" },
      "bell.m.hubFollowBadAddress",
      0,
    ],
    [
      "a current Hub that gives no challenge",
      { challenge: 404 },
      "bell.m.hubFollowNoChallenge",
      0,
    ],
  ];

  it.each(refused)("%s", async (_n, world, key, asked) => {
    const before = structuredClone(user);
    expect(await followHubMove(deps(), { fetch: fetchOf(world) })).toBe(
      "refused",
    );
    store.markRead({ all: true });
    await followHubMove(deps(), { fetch: fetchOf(world) });
    expect(user).toEqual(before);
    expect(readHubBinding(dir)?.origin).toBe(OLD);
    expect(readAgentHubToken(dir, AGENT)?.hubUrl).toBe(OLD);
    expect(toNew().filter((s) => s.auth !== null)).toEqual([]);
    expect(toNew().length).toBe(asked);
    expect(keys()).toEqual([key]);
  });

  it("a config that can't be written changes nothing else", async () => {
    const d = deps({
      writeUser: () => {
        throw new Error("read-only");
      },
    });
    expect(await followHubMove(d, { fetch: fetchOf() })).toBe("refused");
    expect(readHubBinding(dir)?.origin).toBe(OLD);
    expect(readAgentHubToken(dir, AGENT)?.hubUrl).toBe(OLD);
    expect(keys()).toEqual(["bell.m.hubFollowNotSaved"]);
  });
});

const asks = () =>
  sent.filter((x) => x.url.endsWith("/api/install/move-challenge")).length;

function crashed(at: "before" | "after") {
  const snap = `${dir}-snap`;
  let kept: { ws: WorkspacesFile; user: Record<string, unknown> } | null = null;
  const take = () => {
    fs.cpSync(dir, snap, { recursive: true });
    kept = { ws: structuredClone(ws), user: structuredClone(user) };
  };
  return {
    writeUser: (u: Record<string, unknown>) => {
      if (at === "before") take();
      user = structuredClone(u);
      if (at === "after") take();
    },
    restart: () => {
      fs.rmSync(dir, { recursive: true, force: true });
      fs.renameSync(snap, dir);
      ws = kept!.ws;
      user = kept!.user;
      store = new NotificationStore(dir);
    },
  };
}

describe("issue 2461: a crash in the middle of a move", () => {
  it.each(["before", "after"] as const)(
    "just %s the config write, the next start finishes the move",
    async (at) => {
      const c = crashed(at);
      await followHubMove(deps({ writeUser: c.writeUser }), {
        fetch: fetchOf(),
      });
      c.restart();
      const revoked: string[] = [];
      const d = deps({ revoke: async (u) => revoked.push(u) > 0 });
      expect((await hubChangeAtStart(d)).kind).toBe("same");
      expect(revoked).toEqual([]);
      expect(user.hub).toMatchObject({ url: NEW, token: "file:/x/token" });
      expect(readHubBinding(dir)?.origin).toBe(NEW);
      expect(readAgentHubToken(dir, AGENT)?.hubUrl).toBe(NEW);
      expect(ws.workspaces.web).toMatchObject({
        hub_project: { hub: { origin: NEW } },
      });
    },
  );

  it("a link move that fails leaves the config alone", async () => {
    const before = structuredClone(user);
    const d = deps({
      writeWorkspaces: () => {
        throw new Error("read-only");
      },
    });
    expect(await followHubMove(d, { fetch: fetchOf() })).toBe("refused");
    expect(user).toEqual(before);
    expect(readHubBinding(dir)?.origin).toBe(OLD);
    expect((await hubChangeAtStart(deps())).kind).toBe("same");
    expect(user).toEqual(before);
  });
});

describe("issue 2461: a rollback that fails", () => {
  it("keeps the proven move, and the next start finishes it", async () => {
    let writes = 0;
    const d = deps({
      writeWorkspaces: (f) => {
        if (++writes > 1) throw new Error("read-only");
        ws = structuredClone(f);
      },
      writeUser: () => {
        throw new Error("read-only");
      },
    });
    expect(await followHubMove(d, { fetch: fetchOf() })).toBe("refused");
    expect(keys()).toEqual(["bell.m.hubFollowNotSaved"]);
    expect((await hubChangeAtStart(deps())).kind).toBe("same");
    expect(user.hub).toMatchObject({ url: NEW, token: "file:/x/token" });
    expect(readHubBinding(dir)?.origin).toBe(NEW);
    expect(readAgentHubToken(dir, AGENT)?.hubUrl).toBe(NEW);
    expect(ws.workspaces.web).toMatchObject({
      hub_project: { hub: { origin: NEW } },
    });
  });
});

describe("issue 2461: backing off", () => {
  it("a refused proof isn't asked about again for 15 minutes", async () => {
    const fetch = fetchOf({ newSide: () => reply(404, {}) });
    await followHubMove(deps(), { fetch });
    clock += 14 * MINUTE;
    expect(await followHubMove(deps(), { fetch })).toBe("refused");
    expect(asks()).toBe(1);
    clock += 2 * MINUTE;
    await followHubMove(deps(), { fetch });
    expect(asks()).toBe(2);
  });

  it("an address left in the last 24 hours isn't moved back to", async () => {
    await followHubMove(deps(), { fetch: fetchOf() });
    const back = fetchOf({ current: NEW, canonical: OLD });
    sent = [];
    clock += 23 * 60 * MINUTE;
    expect(await followHubMove(deps(), { fetch: back })).toBe("refused");
    expect(asks()).toBe(0);
    expect((user.hub as { url: string }).url).toBe(NEW);
    expect(keys()).toContain("bell.m.hubFollowMovedBack");
    clock += 2 * 60 * MINUTE;
    expect(await followHubMove(deps(), { fetch: back })).toBe("moved");
    expect((user.hub as { url: string }).url).toBe(OLD);
  });
});

describe("issue 2461: only an authenticated answer is trusted", () => {
  it.each([401, 403, 500])(
    "a %s answer carrying the header moves nothing",
    async (whoami) => {
      expect(await followHubMove(deps(), { fetch: fetchOf({ whoami }) })).toBe(
        "same",
      );
      expect(sent.length).toBe(1);
      expect((user.hub as { url: string }).url).toBe(OLD);
      expect(keys()).toEqual([]);
    },
  );

  it("no token, no request", async () => {
    const d = deps({ readToken: async () => null });
    expect(await followHubMove(d, { fetch: fetchOf() })).toBe("same");
    expect(sent).toEqual([]);
  });

  it("the canonical name being the configured one is nothing to do", async () => {
    expect(
      await followHubMove(deps(), { fetch: fetchOf({ canonical: OLD }) }),
    ).toBe("same");
    expect(sent.length).toBe(1);
  });
});
