import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { denAuth } from "./helpers/den-auth.js";
import { asPerson } from "./helpers/as-person.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { NotificationStore } from "../../../src/notifications/notifications.js";

let s: AgentsPageServer;

beforeAll(async () => {
  s = await startAgentsPageServer();
}, 60_000);
afterAll(async () => {
  await s?.stop();
});

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call(method: string, p: string, body?: unknown) {
  const r = await asPerson(s.stateDir, () =>
    fetch(`${s.base}${p}`, {
      method,
      headers: {
        ...denAuth(s.stateDir),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
  return {
    status: r.status,
    json: (await r.json().catch(() => ({}))) as Record<string, unknown>,
  };
}

async function bellFor(id: string) {
  const { json } = await call("GET", "/api/notifications");
  const waiting = (json.waiting as { agent: string; why: string }[]).find(
    (w) => w.agent === id,
  );
  const groups = json.groups as {
    subjects: { subject: string; items: { text: string }[] }[];
  }[];
  const rows = groups
    .flatMap((g) => g.subjects)
    .filter((x) => x.subject === `agent:${id}`)
    .flatMap((x) => x.items.map((i) => i.text));
  return { why: waiting?.why ?? null, rows };
}

const DIALOG = [
  "\x1b[2J\x1b[H",
  "Bash command\r\n",
  "  npm test\r\n",
  "  Run the tests\r\n\r\n",
  "Do you want to proceed?\r\n",
  "\x1b[36m❯\x1b[0m 1. Yes\r\n",
  "  2. Yes, and don't ask again for npm test commands in /work/north/notes\r\n",
  "  3. No, and tell Claude what to do differently (esc)\r\n",
].join("");

async function start(id: string) {
  const r = await call("POST", "/api/workspaces/north/agents", {
    persona: "planner",
    id,
  });
  expect(r.status).toBe(200);
  return s.made.at(-1)!;
}

describe("issue 369: a wait from before a restart doesn't stay in the bell", () => {
  it("withdraws a stopped agent's row and a not-waiting agent's row; keeps a real wait", async () => {
    const gone = await start("p-stopped");
    gone.emit("> ");
    const stop = call("POST", "/api/workspaces/north/agents/p-stopped/stop");
    setTimeout(() => gone.exit(0), 300);
    expect((await stop).status).toBe(200);
    const idle = await start("p-idle");
    idle.emit("\x1b[2J\x1b[H> ");
    const asks = await start("p-asks");
    asks.emit(DIALOG);
    await pause(300);

    await s.webDown();
    const before = new NotificationStore(
      s.stateDir,
      () => new Date(Date.now() - 3_600_000),
    );
    for (const id of ["p-stopped", "p-idle", "p-asks"])
      before.add({
        kind: "waiting",
        subject: `agent:${id}`,
        scope: "workspace/north",
        text: `${id} needs your permission: Bash`,
        msg: {
          key: "bell.m.permissionWhat",
          vars: { name: id, what: "Bash" },
        },
        link: `/agents?project=north&agent=${id}`,
      });
    await s.webUp();

    let a = await bellFor("p-stopped");
    let b = await bellFor("p-idle");
    for (let i = 0; i < 20 && (a.rows.length || b.rows.length); i++) {
      await pause(500);
      a = await bellFor("p-stopped");
      b = await bellFor("p-idle");
    }
    expect(a).toEqual({ why: null, rows: [] });
    expect(b).toEqual({ why: null, rows: [] });
    expect(await bellFor("p-asks")).toEqual({
      why: "permission",
      rows: ["p-asks needs your permission: Bash"],
    });
  }, 90_000);
});
