import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { cmdNotifications } from "../../../src/notifications/notifications-command";
import { NotificationStore } from "../../../src/notifications/notifications";
import type { PersonServer } from "../../../src/sign-in/person-server-cli";

let dir = "";
let out: string[] = [];
let err: string[] = [];

const run = (
  args: string[],
  more: { env?: Record<string, string>; server?: PersonServer } = {},
) =>
  cmdNotifications(args, {
    stateDir: dir,
    env: more.env ?? {},
    ...(more.server ? { server: more.server } : {}),
    out: (l) => out.push(l),
    err: (l) => err.push(l),
  });

const items = () => new NotificationStore(dir).list();
const last = () => JSON.parse(out[out.length - 1]);

const POST = [
  "post",
  "--kind",
  "decision",
  "--title",
  "bell.m.trainStopped",
  "--field",
  "step=gates",
  "--field",
  "code=gate-failed",
  "--link",
  "https://example.com/run/1",
  "--json",
];

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-ntpost-"));
  out = [];
  err = [];
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("notifications post", () => {
  it("stores one entry with the kind, fields and link", async () => {
    expect(await run(POST)).toBe(0);
    const [n, ...more] = items();
    expect(more).toEqual([]);
    expect(n).toMatchObject({
      source: "den",
      kind: "decision",
      link: "https://example.com/run/1",
      read: false,
      msg: {
        key: "bell.m.trainStopped",
        vars: { step: "gates", code: "gate-failed" },
      },
    });
    expect(last()).toEqual({ ok: true, id: n.id, duplicate: false });
  });

  it("the same dedupe key twice makes one entry, read or not", async () => {
    const args = [...POST, "--dedupe", "train:2026-12-11:gates"];
    expect(await run(args)).toBe(0);
    const { id } = last();
    expect(await run(args)).toBe(0);
    expect(last()).toEqual({ ok: true, id, duplicate: true });
    new NotificationStore(dir).markRead({ all: true });
    expect(await run(args)).toBe(0);
    expect(items().map((n) => n.id)).toEqual([id]);
  });

  it("two posts without a dedupe key are two entries", async () => {
    await run(POST);
    await run(POST);
    expect(items()).toHaveLength(2);
  });

  const without = (flag: string) => {
    const i = POST.indexOf(flag);
    return [...POST.slice(0, i), ...POST.slice(i + 2)];
  };
  const withValue = (flag: string, value: string) => {
    const a = [...POST];
    a[a.indexOf(flag) + 1] = value;
    return a;
  };

  it.each([
    ["bad_kind", withValue("--kind", "waiting")],
    ["bad_kind", without("--kind")],
    ["bad_title", withValue("--title", "bell.m.nothing")],
    ["bad_title", withValue("--title", "constructor")],
    ["bad_field", [...POST, "--field", "extra=1"]],
    ["bad_field", without("--field")],
    ["bad_field", withValue("--field", `step=${"x".repeat(201)}`)],
    ["bad_field", [...POST, "--field", "step=again"]],
    ["bad_link", withValue("--link", "http://example.com/")],
    ["bad_link", withValue("--link", "/agents")],
    ["bad_link", withValue("--link", "https://u:p@example.com/")],
    [
      "bad_link",
      withValue("--link", `https://example.com/${"x".repeat(2100)}`),
    ],
    ["bad_dedupe", [...POST, "--dedupe", "x".repeat(201)]],
    ["bad_dedupe", [...POST, "--dedupe", ""]],
    ["bad_agent", [...POST, "--agent", "nobody"]],
  ])("refuses with %s and stores nothing", async (code, args) => {
    expect(await run(args)).toBe(1);
    expect(last()).toMatchObject({ ok: false, code });
    expect(items()).toEqual([]);
  });

  it("posts through the web app when it runs", async () => {
    const seen: unknown[] = [];
    const server: PersonServer = async (method, p, body) => {
      seen.push([method, p, body]);
      return { status: 200, json: { ok: true, id: "n1", duplicate: false } };
    };
    expect(await run([...POST, "--dedupe", "d1"], { server })).toBe(0);
    expect(seen).toEqual([
      [
        "POST",
        "/api/notifications/post",
        {
          kind: "decision",
          title: "bell.m.trainStopped",
          fields: { step: "gates", code: "gate-failed" },
          link: "https://example.com/run/1",
          dedupe: "d1",
        },
      ],
    ]);
    expect(last()).toEqual({ ok: true, id: "n1", duplicate: false });
    expect(items()).toEqual([]);
  });

  it("passes the web app's refusal code on", async () => {
    const server: PersonServer = async () => ({
      status: 429,
      json: { ok: false, code: "post_limit", error: "x" },
    });
    expect(await run(POST, { server })).toBe(1);
    expect(last()).toMatchObject({ ok: false, code: "post_limit" });
  });

  const AGENT = { DEN_AGENT: "agent:planner" };

  it("an agent posts on its own route, and never writes the file itself", async () => {
    const paths: string[] = [];
    const server: PersonServer = async (_m, p) => {
      paths.push(p);
      return { status: 200, json: { ok: true, id: "n1", duplicate: false } };
    };
    expect(await run(POST, { env: AGENT, server })).toBe(0);
    expect(paths).toEqual(["/api/agents/self/bell-post"]);
    expect(await run(POST, { env: AGENT, server: async () => null })).toBe(1);
    expect(last()).toMatchObject({ ok: false, code: "no_server" });
    expect(items()).toEqual([]);
  });
});
