import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { connectHost, type HostClient } from "../../../src/sessions/client.js";
import { SessionHost } from "../../../src/sessions/host.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { sentLinesOf } from "../../../src/notifications/notification-service.js";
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

describe("issue 3266: a line typed through den sessions attach", () => {
  it("the host stamps sentAt for a sent line only: not typing, a terminal reply or a pasted line break", async () => {
    const { c, made, id } = await setup();
    c.write(id, Buffer.from("yes"));
    c.write(id, Buffer.from("\u001b[12;40R"));
    c.write(id, Buffer.from("\u001b[200~a\rb\u001b[201~"));
    await until(() => made[0].writes.length === 3);
    expect(await sentAt(c)).toBeUndefined();
    c.write(id, Buffer.from("\r"));
    await until(() => made[0].writes.length === 4);
    expect(Date.parse((await sentAt(c)) ?? "")).not.toBeNaN();
  });

  it("Den hears of it once, from the session list, and not for a line its own web terminal sent", async () => {
    const { c, made, id } = await setup();
    const seen = new Map<string, string>();
    const web = new Map<string, number>();
    const heard = async () =>
      sentLinesOf(await c.list(), seen, (s) => web.get(s) ?? 0);
    expect(await heard()).toEqual([]);
    c.write(id, Buffer.from("yes\r"));
    await until(() => made[0].writes.length === 1);
    expect(await heard()).toEqual([id]);
    expect(await heard()).toEqual([]);
    web.set(id, Date.now());
    c.write(id, Buffer.from("no\r"));
    await until(() => made[0].writes.length === 2);
    expect(await heard()).toEqual([]);
  });

  it("a line sent before Den first looked is not replayed", async () => {
    const { c, made, id } = await setup();
    c.write(id, Buffer.from("old\r"));
    await until(() => made[0].writes.length === 1);
    const seen = new Map<string, string>();
    expect(sentLinesOf(await c.list(), seen, () => 0)).toEqual([]);
  });
});
