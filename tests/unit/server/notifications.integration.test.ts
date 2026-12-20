import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { denAuth } from "./helpers/den-auth.js";
import { asPersonIf } from "./helpers/as-person.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { actorTokenOf } from "../../../src/sign-in/actor-token.js";
import { notificationDeps } from "../../../src/notifications/notification-service.js";

let s: AgentsPageServer;
let agentToken = "";

beforeAll(async () => {
  s = await startAgentsPageServer({
    userYml: "notifications:\n  asks_per_hour: 2\n",
  });
}, 60_000);
afterAll(async () => {
  await s?.stop();
});

async function call(
  method: string,
  p: string,
  body?: unknown,
  as: "person" | "agent" = "person",
) {
  const r = await asPersonIf(as === "person", s.stateDir, () =>
    fetch(`${s.base}${p}`, {
      method,
      headers: {
        ...(as === "person"
          ? denAuth(s.stateDir)
          : { authorization: `Bearer ${agentToken}` }),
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

const planner = async () =>
  (
    (await call("GET", "/api/sessions?ws=north")).json.sessions as Record<
      string,
      unknown
    >[]
  ).find((r) => r.agent === "planner");

describe("NT: the bell on the real server", () => {
  it("an agent says it waits: the bell has it, its row says waiting", async () => {
    const start = await call("POST", "/api/workspaces/north/agents", {
      persona: "planner",
    });
    expect(start.status).toBe(200);
    const pty = s.made.at(-1)!;
    agentToken = actorTokenOf(pty.opts.env) ?? "";
    expect(agentToken).toBeTruthy();
    pty.emit("> ");
    await new Promise((r) => setTimeout(r, 300));
    const said = await call(
      "POST",
      "/api/agents/self/attention",
      { event: "waiting", why: "permission" },
      "agent",
    );
    expect(said.status).toBe(200);
    const bell = await call("GET", "/api/notifications");
    expect(bell.json.unread).toBe(1);
    const g = bell.json.groups as {
      scope: string;
      subjects: { subject: string; items: { text: string; link: string }[] }[];
    }[];
    expect(g[0].scope).toBe("workspace/north");
    expect(g[0].subjects[0].subject).toBe("agent:planner");
    expect(g[0].subjects[0].items[0].text).toMatch(/needs your permission$/);
    expect(g[0].subjects[0].items[0].link).toBe(
      "/agents?project=north&agent=planner",
    );
    expect((await planner())?.waiting).toBe(true);
    expect((await planner())?.waitingWhy).toBe("permission");
  }, 60_000);

  it("the 0.4.41 gate: its output moving doesn't clear it (Claude Code redraws its prompt); its next hook does", async () => {
    s.made.at(-1)!.emit("\x1b[2K> Do you want to proceed?\r\n");
    await new Promise((r) => setTimeout(r, 5000));
    expect((await planner())?.waiting).toBe(true);
    expect(
      (
        await call(
          "POST",
          "/api/agents/self/attention",
          { event: "resumed", from: "tool", hooked: true },
          "agent",
        )
      ).status,
    ).toBe(200);
    expect((await planner())?.waiting).not.toBe(true);
    expect((await call("GET", "/api/notifications")).json.unread).toBe(0);
  }, 30_000);

  it("the turn's end: finished; mark read, then clear", async () => {
    await call(
      "POST",
      "/api/agents/self/attention",
      { event: "finished" },
      "agent",
    );
    const quiet = await call("GET", "/api/notifications");
    expect(quiet.json).toMatchObject({ unread: 0, groups: [] });
    expect(quiet.json.off).toContain("finished");
    expect(
      (await call("POST", "/api/settings", { bell_kinds: { finished: true } }))
        .status,
    ).toBe(200);
    const bell = await call("GET", "/api/notifications");
    expect(bell.json.unread).toBe(0);
    expect(bell.json.off).not.toContain("finished");
    expect(bell.json.groups).toEqual([]);
    expect(bell.json.done).toEqual([
      expect.objectContaining({ agent: "planner" }),
    ]);
    expect(bell.json.updates).toMatchObject({ count: 0, unread: 0 });
  }, 30_000);

  it("a person can't say an agent waits; an agent can't change the bell", async () => {
    expect(
      (
        await call("POST", "/api/agents/self/attention", {
          event: "waiting",
          why: "input",
        })
      ).status,
    ).toBe(403);
    expect(
      (await call("POST", "/api/notifications/read", { all: true }, "agent"))
        .status,
    ).toBe(403);
    expect(
      (
        await call(
          "POST",
          "/api/agents/self/attention",
          { event: "nope" },
          "agent",
        )
      ).status,
    ).toBe(400);
  }, 30_000);

  it("ask_human: the question is in the bell; past the limit, held back", async () => {
    await call("POST", "/api/notifications/clear", {});
    const ask = (text: string) =>
      call(
        "POST",
        "/api/agents/self/attention",
        { event: "waiting", why: "asked", text },
        "agent",
      );
    expect((await ask("Ship the north fix today?")).status).toBe(200);
    const g = (await call("GET", "/api/notifications")).json.groups as {
      subjects: { items: { text: string }[] }[];
    }[];
    expect(g[0].subjects[0].items[0].text).toMatch(
      /asked: Ship the north fix today\?$/,
    );
    expect((await planner())?.waitingWhy).toBe("asked");
    expect((await ask("And the south one?")).status).toBe(200);
    const held = await ask("A third?");
    expect(held.status).toBe(429);
    expect(held.json.code).toBe("ask_limit");
    expect(
      (
        await call(
          "POST",
          "/api/agents/self/attention",
          { event: "waiting", why: "input" },
          "agent",
        )
      ).status,
    ).toBe(200);
    await call("POST", "/api/notifications/read", { all: true });
    await call("POST", "/api/notifications/clear", {});
  }, 30_000);

  it("muted: nothing new for that agent", async () => {
    expect(
      (
        await call("POST", "/api/notifications/mute", {
          target: "agent:planner",
          minutes: 30,
        })
      ).status,
    ).toBe(200);
    await call(
      "POST",
      "/api/agents/self/attention",
      { event: "waiting", why: "input" },
      "agent",
    );
    expect((await call("GET", "/api/notifications")).json.unread).toBe(0);
  }, 30_000);

  it("ATTN-5: opening the agent clears its updates (#142: they go)", async () => {
    await call("POST", "/api/notifications/mute", {
      target: "agent:planner",
      minutes: 0,
    });
    notificationDeps().attention.answered("planner");
    await new Promise((r) => setTimeout(r, 1100));
    await call(
      "POST",
      "/api/agents/self/attention",
      { event: "resumed", from: "prompt" },
      "agent",
    );
    await call("POST", "/api/notifications/read", { all: true });
    await call("POST", "/api/notifications/clear", {});
    await call(
      "POST",
      "/api/agents/self/attention",
      { event: "finished" },
      "agent",
    );
    const before = (await call("GET", "/api/notifications")).json;
    expect(before.done).toEqual([
      expect.objectContaining({ agent: "planner" }),
    ]);
    expect(before.updates).toMatchObject({ count: 0, unread: 0 });
    expect(
      (
        await call("POST", "/api/notifications/looking", {
          agents: ["planner"],
        })
      ).status,
    ).toBe(200);
    const seen = await call("GET", "/api/notifications");
    expect(seen.json.done).toEqual([]);
    expect(seen.json.updates).toMatchObject({ count: 0, unread: 0 });
  }, 30_000);
});
