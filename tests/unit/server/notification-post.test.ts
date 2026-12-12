import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import fs from "node:fs";
import type * as http from "node:http";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { handleNotificationRoutes } from "../../../src/notifications/notification-routes";
import {
  AskLimit,
  NotificationStore,
} from "../../../src/notifications/notifications";
import {
  setPrincipal,
  type Principal,
} from "../../../src/sign-in/request-guard";

let dir = "";
let store: NotificationStore;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-ntroute-"));
  store = new NotificationStore(dir);
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const PERSON = { kind: "person", actor: "person:a" } as Principal;
const AGENT = {
  kind: "agent",
  actor: "agent:planner",
  workspace: "north",
} as unknown as Principal;
const BODY = {
  kind: "service",
  title: "bell.m.quarantineExpiring",
  fields: { file: "tests/a.test.ts", expires: "2026-12-13" },
};

async function post(
  url: string,
  who: Principal,
  body: unknown,
  perHour = 60,
  limit = new AskLimit(),
) {
  const req = new PassThrough() as unknown as http.IncomingMessage &
    PassThrough;
  Object.assign(req, { method: "POST", url, headers: {} });
  setPrincipal(req, who);
  (req as PassThrough).end(JSON.stringify(body));
  const got = { status: 0, body: "" };
  const res = {
    headersSent: false,
    setHeader: () => undefined,
    writeHead: (s: number) => {
      got.status = s;
      return res;
    },
    end: (b?: string) => {
      got.body = b ?? "";
    },
  } as unknown as http.ServerResponse;
  await handleNotificationRoutes(req, res, url, {
    store,
    attention: {} as never,
    asks: { limit, perHour: () => perHour },
    agentProjects: () => new Map([["planner", "north"]]),
  });
  return { status: got.status, json: JSON.parse(got.body) };
}

const SELF = "/api/agents/self/bell-post";
const MINE = "/api/notifications/post";

describe("bell post routes", () => {
  it("the person posts for an agent's bell", async () => {
    const r = await post(MINE, PERSON, { ...BODY, agent: "planner" });
    expect(r.status).toBe(200);
    expect(store.list()).toMatchObject([
      { id: r.json.id, subject: "agent:planner", scope: "workspace/north" },
    ]);
  });

  it("an agent posts to its person's bell, under its own project", async () => {
    const r = await post(SELF, AGENT, BODY);
    expect(r.status).toBe(200);
    expect(store.list()).toMatchObject([
      {
        id: r.json.id,
        subject: "agent:planner",
        scope: "workspace/north",
        msg: { key: `${BODY.title}Agent`, vars: { name: "planner" } },
      },
    ]);
  });

  it.each([
    ["not_yours", 403, SELF, AGENT, { ...BODY, agent: "builder" }],
    ["person_only", 403, MINE, AGENT, BODY],
    ["agent_only", 403, SELF, PERSON, BODY],
    ["bad_kind", 400, MINE, PERSON, { ...BODY, kind: "shared" }],
    ["bad_field", 400, MINE, PERSON, { ...BODY, fields: [1] }],
    ["bad_agent", 400, MINE, PERSON, { ...BODY, agent: "nobody" }],
  ])("%s: nothing is stored", async (code, status, url, who, body) => {
    const r = await post(url, who, body);
    expect([r.status, r.json.code]).toEqual([status, code]);
    expect(store.list()).toEqual([]);
  });

  it("an agent's posts are limited per hour", async () => {
    const limit = new AskLimit();
    await post(SELF, AGENT, BODY, 1, limit);
    const r = await post(SELF, AGENT, BODY, 1, limit);
    expect([r.status, r.json.code]).toEqual([429, "post_limit"]);
    expect(store.list()).toHaveLength(1);
  });
});

describe("an agent's post in the bell", () => {
  it("is worded with the agent's name; a person's own post is not", async () => {
    await post(SELF, AGENT, BODY);
    await post(MINE, PERSON, { ...BODY, agent: "planner" });
    expect(
      store
        .list()
        .map((n) => [n.msg?.key, n.msg?.vars.name ?? null])
        .sort(),
    ).toEqual([
      [BODY.title, null],
      [`${BODY.title}Agent`, "planner"],
    ]);
  });
});

describe("dedupe keys", () => {
  it("an agent's key never hides the person's post with the same key", async () => {
    const body = { ...BODY, dedupe: "train:2026-12-12:promote:bed_fail" };
    await post(SELF, AGENT, body);
    const r = await post(MINE, PERSON, body);
    expect(r.json.duplicate).not.toBe(true);
    expect(store.list()).toHaveLength(2);
  });

  it("an agent's repeat of its own key is still one entry", async () => {
    const body = { ...BODY, dedupe: "k1" };
    await post(SELF, AGENT, body);
    const r = await post(SELF, AGENT, body);
    expect(r.json.duplicate).toBe(true);
    expect(store.list()).toHaveLength(1);
  });
});

describe("a posted entry is not overwritten by Den's own note", () => {
  it("add() with the same subject and kind leaves an agent's post alone", async () => {
    await post(SELF, AGENT, { ...BODY, dedupe: "k2" });
    await post(SELF, AGENT, { ...BODY, fields: { ...BODY.fields, file: "b" } });
    store.add({
      kind: "service",
      subject: "agent:planner",
      scope: "workspace/north",
      text: "own",
    });
    const items = store.list();
    expect(items).toHaveLength(3);
    expect(
      items.filter((n) => n.msg?.key === `${BODY.title}Agent`),
    ).toHaveLength(2);
  });
});
