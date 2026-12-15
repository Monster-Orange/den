import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { denAuth } from "./helpers/den-auth.js";
import { asPerson } from "./helpers/as-person.js";
import { signedIn } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { actorTokenOf } from "../../../src/sign-in/actor-token.js";

const READY = "\x1b[2J\x1b[H> ";
const DIALOG =
  "\x1b[2J\x1b[HDo you want to proceed?\r\n❯ 1. Yes\r\n  2. No\r\n";

let s: AgentsPageServer;
let token = "";

beforeAll(async () => {
  s = await startAgentsPageServer();
  const r = await asPerson(s.stateDir, () =>
    fetch(`${s.base}/api/workspaces/north/agents`, {
      method: "POST",
      headers: { ...denAuth(s.stateDir), "content-type": "application/json" },
      body: JSON.stringify({ persona: "planner" }),
    }),
  );
  expect(r.status).toBe(200);
  token = actorTokenOf(pty().opts.env) ?? "";
  expect(token).toBeTruthy();
  pty().emit(READY);
}, 60_000);
afterAll(async () => {
  await s?.stop();
});

const pty = () => s.made.at(-1)!;

const typed = () => Buffer.concat(pty().writes).toString("utf-8");
const times = (needle: string) => typed().split(needle).length - 1;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until(ok: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (!ok() && Date.now() < end) await sleep(200);
  return ok();
}

async function asAgent(p: string, body: unknown, as = token) {
  const r = await fetch(`${s.base}${p}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${as}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  return { status: r.status, body: (await r.json()) as { id?: string } };
}

async function finishedWatch(name: string): Promise<string> {
  const file = path.join(s.wsDir("north"), name);
  const r = await asAgent("/api/agents/self/github-watches", { file });
  expect(r.status).toBe(200);
  fs.writeFileSync(file, "done\n");
  return name;
}

describe("issue 2790: a change waiting for Allow holds no notices", () => {
  it("a finished watch is typed into the idle agent while its change waits", async () => {
    const asked = await asAgent("/api/approvals", {
      action: "workspace_create",
      args: { name: "east" },
      ask: true,
      note: "test",
    });
    expect([asked.status, asked.body]).toEqual([202, expect.anything()]);
    const name = await finishedWatch("first.txt");
    expect(await until(() => times(name) > 0, 30_000)).toBe(true);
  }, 60_000);

  it("a permission dialog on the screen still holds them, change waiting or not", async () => {
    pty().emit(DIALOG);
    const name = await finishedWatch("second.txt");
    expect(await until(() => times(name) > 0, 15_000)).toBe(false);
    pty().emit(READY);
    expect(await until(() => times(name) > 0, 30_000)).toBe(true);
  }, 60_000);

  it("the Allow's own result reaches the agent once", async () => {
    const r2 = await asPerson(s.stateDir, () =>
      fetch(`${s.base}/api/workspaces/north/agents`, {
        method: "POST",
        headers: { ...denAuth(s.stateDir), "content-type": "application/json" },
        body: JSON.stringify({ persona: "planner" }),
      }),
    );
    expect(r2.status).toBe(200);
    const second = pty();
    const token2 = actorTokenOf(second.opts.env) ?? "";
    expect(token2).toBeTruthy();
    expect(token2).not.toBe(token);
    second.emit(READY);
    const asked = await asAgent(
      "/api/approvals",
      {
        action: "workspace_create",
        args: { name: "west" },
        ask: true,
        note: "test",
      },
      token2,
    );
    expect(asked.status).toBe(202);
    const id = asked.body.id!;
    const me = await signedIn(s.stateDir, s.base);
    const r = await fetch(`${s.base}/api/approvals/${id}/decide`, {
      method: "POST",
      headers: {
        ...me.headers,
        "x-den-approve-key": me.approveKey,
        "content-type": "application/json",
      },
      body: JSON.stringify({ decision: "allow" }),
    });
    expect(r.status).toBe(200);
    const seen = () =>
      Buffer.concat(second.writes).toString("utf-8").split(id).length - 1;
    expect(await until(() => seen() > 0, 30_000)).toBe(true);
    await sleep(8_000);
    expect(seen()).toBe(1);
  }, 90_000);
});
