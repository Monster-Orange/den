import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { connectHost, type HostClient } from "../../../src/sessions/client.js";
import { SessionHost } from "../../../src/sessions/host.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { sentLinesOf } from "../../../src/notifications/notification-service.js";
import { Attention } from "../../../src/notifications/attention.js";
import {
  NotificationStore,
  isOpenAsk,
} from "../../../src/notifications/notifications.js";
import { scriptedFactory, type ScriptedPty } from "./helpers/fake-pty.js";

const tmps: string[] = [];
const hosts: SessionHost[] = [];
const clients: HostClient[] = [];

async function setup(): Promise<{
  c: HostClient;
  made: ScriptedPty[];
  id: string;
}> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-3266-"));
  tmps.push(dir);
  const { factory, made } = scriptedFactory();
  const h = new SessionHost({
    stateDir: dir,
    pty: () => ({ available: true, factory }),
    flushMs: 0,
    log: () => undefined,
  });
  hosts.push(h);
  expect(await h.listen()).toBe("listening");
  const c = await connectHost(sessionPaths(dir).socket);
  clients.push(c);
  const { ref } = await c.start({
    name: "acme-north:planner",
    cwd: os.tmpdir(),
    argv: ["sh", "-c", "true"],
    env: { PATH: "/usr/bin:/bin" },
    cols: 80,
    rows: 24,
  });
  return { c, made, id: ref.id };
}

const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean, ms = 2000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("timed out waiting");
    await tick();
  }
}

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  for (const h of hosts.splice(0)) await h.close();
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

const sentAt = async (c: HostClient) =>
  ((await c.list())[0] as { sentAt?: string }).sentAt;
const PERSON = { person: true } as const;

describe("issue 3266: a line typed through den sessions attach", () => {
  it("the host stamps sentAt for a person's sent line only: not typing, a terminal reply, a pasted line break, or Den's own delivery", async () => {
    const { c, made, id } = await setup();
    c.write(id, Buffer.from("yes"), PERSON);
    c.write(id, Buffer.from("\u001b[12;40R"), PERSON);
    c.write(id, Buffer.from("\u001b[200~a\rb\u001b[201~"), PERSON);
    c.write(id, Buffer.from("a message from a peer"));
    c.write(id, Buffer.from("\r"));
    await until(() => made[0].writes.length === 5);
    expect(await sentAt(c)).toBeUndefined();
    c.write(id, Buffer.from("\r"), PERSON);
    await until(() => made[0].writes.length === 6);
    expect(Date.parse((await sentAt(c)) ?? "")).not.toBeNaN();
  });

  it("Den hears of a person's line once, and not again", async () => {
    const { c, made, id } = await setup();
    const seen = new Map<string, string>();
    const heard = async () => sentLinesOf(await c.list(), seen);
    expect(await heard()).toEqual([]);
    c.write(id, Buffer.from("yes\r"), PERSON);
    await until(() => made[0].writes.length === 1);
    expect(await heard()).toEqual([id]);
    expect(await heard()).toEqual([]);
  });

  it("a line sent before Den first looked is not replayed", async () => {
    const { c, made, id } = await setup();
    c.write(id, Buffer.from("old\r"), PERSON);
    await until(() => made[0].writes.length === 1);
    expect(sentLinesOf(await c.list(), new Map())).toEqual([]);
  });

  it("an open question ends for the person's line, and stays for Den's own delivery with Enter", async () => {
    const { c, made, id } = await setup();
    const dir = tmps[0];
    const store = new NotificationStore(dir);
    const a = new Attention({
      store,
      outputMark: async () => "m",
      nameOf: () => "Planner",
    });
    const open = () =>
      store.list().filter((n) => n.subject === "agent:planner" && isOpenAsk(n));
    await a.event("planner", "north", {
      event: "waiting",
      why: "asked",
      text: "Ship it?",
    });
    expect(open()).toHaveLength(1);
    const seen = new Map<string, string>();
    sentLinesOf(await c.list(), seen);
    const apply = async () => {
      for (const sid of sentLinesOf(await c.list(), seen))
        if (sid === id) a.typed("planner", true, false);
    };
    c.write(id, Buffer.from("a note from a peer"));
    c.write(id, Buffer.from("\r"));
    await until(() => made[0].writes.length === 2);
    await apply();
    expect(open()).toHaveLength(1);
    c.write(id, Buffer.from("yes\r"), PERSON);
    await until(() => made[0].writes.length === 3);
    await apply();
    expect(open()).toHaveLength(0);
  });
});
