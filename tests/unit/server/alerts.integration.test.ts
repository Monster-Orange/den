import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { denAuth } from "./helpers/den-auth.js";
import { asPerson, asPersonIf } from "./helpers/as-person.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { actorTokenOf } from "../../../src/sign-in/actor-token.js";
import { startPushStub } from "./helpers/push-stub.js";
import { signedIn } from "./helpers/signed-in.js";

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
  token = actorTokenOf(s.made.at(-1)!.opts.env) ?? "";
  s.made.at(-1)!.emit("> ");
}, 90_000);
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
          : { authorization: `Bearer ${token}` }),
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

type A = { body: string; link: string; why: string; title: string };

describe("issue 172: alerts on the real server", () => {
  it("a wait and a held write each alert once; an agent can't read them", async () => {
    const first = await call("GET", "/api/alerts");
    expect(first.status).toBe(200);
    expect(first.json.alerts).toEqual([]);
    const seq = first.json.seq as number;

    expect(
      (
        await call(
          "POST",
          "/api/agents/self/attention",
          {
            event: "waiting",
            why: "permission",
            what: "Bash: curl -H 'x-key: sk-live-9'",
            hooked: true,
          },
          "agent",
        )
      ).status,
    ).toBe(200);
    const held = await call(
      "POST",
      "/api/approvals",
      {
        action: "workspace_create",
        args: { name: "southward" },
        ask: true,
        note: "the person should pick",
      },
      "agent",
    );
    expect(held.status).toBe(202);

    const got = await call("GET", `/api/alerts?after=${seq}`);
    const alerts = got.json.alerts as A[];
    expect(alerts.map((a) => [a.why, a.body, a.link])).toEqual([
      [
        "permission",
        "planner needs your permission",
        "/agents?project=north&agent=planner",
      ],
      [
        "allow",
        "planner needs your Allow",
        "/agents?project=north&agent=planner",
      ],
    ]);
    const text = JSON.stringify(alerts);
    expect(text).not.toContain("sk-live");
    expect(text).not.toContain("southward");
    expect(alerts[0].title).toBeTruthy();
    expect(alerts.map((a) => (a as A & { project: string }).project)).toEqual([
      "north",
      "north",
    ]);
    expect(got.json.count).toBe(1);
    expect(got.json.prefs).toEqual({
      desktop: true,
      sound: false,
      tab_count: true,
    });

    const byAgent = await call("GET", "/api/alerts", undefined, "agent");
    expect(byAgent.status).toBe(403);
  }, 60_000);

  it("S2: a subscribed device gets the alert by push, encrypted; unsubscribed, none", async () => {
    const stub = await startPushStub();
    try {
      const key = await call("GET", "/api/alerts/push-key");
      expect(key.status).toBe(200);
      expect(Buffer.from(String(key.json.publicKey), "base64url")).toHaveLength(
        65,
      );
      expect(
        (await call("GET", "/api/alerts/push-key", undefined, "agent")).status,
      ).toBe(403);
      expect(
        (
          await call(
            "POST",
            "/api/alerts/subscribe",
            { subscription: stub.subscription },
            "agent",
          )
        ).status,
      ).toBe(403);
      expect(
        (
          await call("POST", "/api/alerts/subscribe", {
            subscription: { endpoint: "http://push.example/x" },
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await call("POST", "/api/alerts/subscribe", {
            subscription: stub.subscription,
          })
        ).status,
      ).toBe(200);
      await call(
        "POST",
        "/api/agents/self/attention",
        { event: "resumed", from: "session" },
        "agent",
      );
      await call(
        "POST",
        "/api/agents/self/attention",
        {
          event: "waiting",
          why: "asked",
          text: "Which code, 424242?",
          hooked: true,
        },
        "agent",
      );
      for (let i = 0; i < 100 && !stub.received.length; i++)
        await new Promise((r) => setTimeout(r, 100));
      expect(stub.received).toHaveLength(1);
      const got = stub.received[0];
      expect(got.vapidOk).toBe(true);
      expect(JSON.parse(got.text!)).toMatchObject({
        title: "planner asked you",
        body: "north",
        link: "/agents?project=north&agent=planner",
      });
      expect(got.text).not.toContain("424242");
      expect(
        (
          await call("POST", "/api/alerts/unsubscribe", {
            endpoint: stub.subscription.endpoint,
          })
        ).status,
      ).toBe(200);
      await call(
        "POST",
        "/api/agents/self/attention",
        { event: "resumed", from: "session" },
        "agent",
      );
      await call(
        "POST",
        "/api/agents/self/attention",
        { event: "waiting", why: "permission", hooked: true },
        "agent",
      );
      await new Promise((r) => setTimeout(r, 1500));
      expect(stub.received).toHaveLength(1);
    } finally {
      await stub.close();
    }
  }, 60_000);

  it("issue 367: Settings' push limits reach the push; an agent can't set them", async () => {
    const stub = await startPushStub();
    try {
      expect(
        (
          await call(
            "POST",
            "/api/settings",
            { alerts: { push_ttl_seconds: 60 } },
            "agent",
          )
        ).status,
      ).toBe(403);
      expect(
        (
          await call("POST", "/api/settings", {
            alerts: { push_ttl_seconds: 60, push_timeout_seconds: 20 },
          })
        ).status,
      ).toBe(200);
      expect(
        (
          await call("POST", "/api/settings", {
            alerts: { push_ttl_seconds: -1 },
          })
        ).status,
      ).toBe(400);
      expect((await call("GET", "/api/settings")).json.alerts).toMatchObject({
        push_ttl_seconds: 60,
        push_timeout_seconds: 20,
      });
      expect(
        (
          await call("POST", "/api/alerts/subscribe", {
            subscription: stub.subscription,
          })
        ).status,
      ).toBe(200);
      await call(
        "POST",
        "/api/agents/self/attention",
        { event: "resumed", from: "session" },
        "agent",
      );
      await call(
        "POST",
        "/api/agents/self/attention",
        { event: "waiting", why: "permission", hooked: true },
        "agent",
      );
      for (let i = 0; i < 100 && !stub.received.length; i++)
        await new Promise((r) => setTimeout(r, 100));
      expect(stub.received).toHaveLength(1);
      expect(stub.received[0].headers.ttl).toBe("60");
    } finally {
      await call("POST", "/api/alerts/unsubscribe", {
        endpoint: stub.subscription.endpoint,
      });
      await call("POST", "/api/settings", {
        alerts: { push_ttl_seconds: null, push_timeout_seconds: null },
      });
      await call(
        "POST",
        "/api/agents/self/attention",
        { event: "resumed", from: "session" },
        "agent",
      );
      await stub.close();
    }
  }, 60_000);

  it("the person's devices: listed without endpoints, a test alert reaches each and says how it went, one can be forgotten", async () => {
    const stub = await startPushStub();
    type D = {
      id: string;
      service: string;
      device: string;
      at: string;
      status?: number;
      reached?: boolean;
      gone?: boolean;
    };
    const devices = async () =>
      (await call("GET", "/api/alerts/devices")).json.devices as D[];
    try {
      expect(
        (await call("GET", "/api/alerts/devices", undefined, "agent")).status,
      ).toBe(403);
      expect(await devices()).toEqual([]);
      const none = await call("POST", "/api/alerts/test", {});
      expect(none.status).toBe(200);
      expect(none.json.devices).toEqual([]);
      const r = await asPerson(s.stateDir, () =>
        fetch(`${s.base}/api/alerts/subscribe`, {
          method: "POST",
          headers: {
            ...denAuth(s.stateDir),
            "content-type": "application/json",
            "user-agent":
              "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15",
          },
          body: JSON.stringify({ subscription: stub.subscription }),
        }),
      );
      expect(r.status).toBe(200);
      const list = await devices();
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({ service: "other", device: "iPhone" });
      expect(list[0].id).toMatch(/^[0-9a-f]{16}$/);
      expect(Number.isNaN(Date.parse(list[0].at))).toBe(false);
      expect(JSON.stringify(list)).not.toContain(stub.subscription.endpoint);
      expect(JSON.stringify(list)).not.toContain(stub.subscription.keys.auth);
      expect((await call("POST", "/api/alerts/test", {}, "agent")).status).toBe(
        403,
      );
      const t = await call("POST", "/api/alerts/test", {});
      expect(t.status).toBe(200);
      expect(t.json.devices).toEqual([
        { ...list[0], status: 201, reached: true, gone: false },
      ]);
      expect(stub.received).toHaveLength(1);
      expect(stub.received[0].vapidOk).toBe(true);
      expect(JSON.parse(stub.received[0].text!)).toMatchObject({
        body: "Test alert: this device gets alerts when an agent needs you.",
        link: "/settings#notifications",
      });
      stub.answer = 500;
      const bad = await call("POST", "/api/alerts/test", {});
      expect((bad.json.devices as D[])[0]).toMatchObject({
        status: 500,
        reached: false,
        gone: false,
      });
      expect(await devices()).toHaveLength(1);
      stub.answer = 201;
      expect(
        (await call("POST", "/api/alerts/forget", { id: list[0].id }, "agent"))
          .status,
      ).toBe(403);
      const f = await call("POST", "/api/alerts/forget", { id: list[0].id });
      expect(f.json).toMatchObject({ ok: true, removed: true });
      expect(await devices()).toEqual([]);
      await call("POST", "/api/alerts/subscribe", {
        subscription: stub.subscription,
      });
      stub.answer = 410;
      const gone = await call("POST", "/api/alerts/test", {});
      expect((gone.json.devices as D[])[0]).toMatchObject({
        status: 410,
        reached: false,
        gone: true,
      });
      expect(await devices()).toEqual([]);
    } finally {
      stub.answer = 201;
      await call("POST", "/api/alerts/unsubscribe", {
        endpoint: stub.subscription.endpoint,
      });
      await stub.close();
    }
  }, 60_000);

  it("issue 172: a write on what the person watches, or calls critical, alerts desktop and phone; the same write unwatched runs with no alert", async () => {
    const stub = await startPushStub();
    const me = await signedIn(s.stateDir, s.base);
    const ask = (name: string) =>
      call(
        "POST",
        "/api/approvals",
        { action: "workspace_create", args: { name } },
        "agent",
      );
    const deny = async (id: unknown) => {
      const r = await fetch(`${s.base}/api/approvals/${String(id)}/decide`, {
        method: "POST",
        headers: {
          ...me.headers,
          "x-den-approve-key": me.approveKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({ decision: "deny" }),
      });
      expect(r.status).toBe(200);
    };
    const alertsAfter = async (seq: number) =>
      (await call("GET", `/api/alerts?after=${seq}`)).json.alerts as A[];
    const seqNow = async () =>
      (await call("GET", "/api/alerts")).json.seq as number;
    const pushed = async (n: number) => {
      for (let i = 0; i < 100 && stub.received.length < n; i++)
        await new Promise((r) => setTimeout(r, 100));
      return stub.received.length;
    };
    const needsAllow = [
      [
        "allow",
        "planner needs your Allow",
        "/agents?project=north&agent=planner",
      ],
    ];
    const shown = (alerts: A[]) => alerts.map((a) => [a.why, a.body, a.link]);
    try {
      expect(
        (
          await call("POST", "/api/alerts/subscribe", {
            subscription: stub.subscription,
          })
        ).status,
      ).toBe(200);

      expect(await s.settings({ approvals_watch: ["project:eastward"] })).toBe(
        200,
      );
      let seq = await seqNow();
      const watched = await ask("eastward");
      expect([watched.status, watched.json.state]).toEqual([202, "pending"]);
      expect(shown(await alertsAfter(seq))).toEqual(needsAllow);
      expect(await pushed(1)).toBe(1);
      expect(JSON.parse(stub.received[0].text!)).toMatchObject({
        title: "planner needs your Allow",
        link: "/agents?project=north&agent=planner",
      });
      await deny(watched.json.id);

      expect(await s.settings({ approvals_watch: null })).toBe(200);
      seq = await seqNow();
      const unwatched = await ask("eastward");
      expect([unwatched.status, unwatched.json.state]).toEqual([202, "done"]);
      await new Promise((r) => setTimeout(r, 1500));
      expect(await alertsAfter(seq)).toEqual([]);
      expect(stub.received).toHaveLength(1);

      expect(
        await s.settings({ approvals_critical: ["workspace_create"] }),
      ).toBe(200);
      seq = await seqNow();
      const critical = await ask("westward");
      expect([critical.status, critical.json.state]).toEqual([202, "pending"]);
      expect(shown(await alertsAfter(seq))).toEqual(needsAllow);
      expect(await pushed(2)).toBe(2);
      await deny(critical.json.id);
    } finally {
      await s.settings({ approvals_watch: null, approvals_critical: null });
      await call("POST", "/api/alerts/unsubscribe", {
        endpoint: stub.subscription.endpoint,
      });
      await stub.close();
    }
  }, 60_000);
});
