import { afterEach, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
import * as path from "path";
import { resolveAgentsDeps } from "../../../src/agents/agent-ops.js";
import {
  checkPersonaCopyAll,
  planPersonaCopyAll,
  runPersonaCopyAll,
} from "../../../src/agents/hub-persona-copy-all.js";
import {
  createApprovalQueue,
  handleApprovalRoutes,
} from "../../../src/approvals/approval-routes.js";
import {
  isCriticalWrite,
  policyFor,
} from "../../../src/approvals/approval-policy.js";
import type { AskedBy } from "../../../src/approvals/approvals.js";
import { heldActions } from "../../../src/approvals/held-actions.js";
import { mintActorToken } from "../../../src/sign-in/actor-token.js";
import { recentActions } from "../../../src/logs-audit/audit.js";
import { writeLocalPersona } from "../../../src/shared/agents/persona-store.js";
import {
  setPrincipal,
  type GuardResult,
  type Principal,
} from "../../../src/sign-in/request-guard.js";
import {
  APPROVE_KEY_HEADER,
  approveKeyHash,
} from "../../../src/sign-in/web-session.js";
import { cleanupRigs, rig, type Rig } from "./helpers/rig.js";

jest.setTimeout(30_000);
const APPROVE_KEY = "k".repeat(43);
afterEach(cleanupRigs);

interface Kept {
  slug: string;
  version: number;
  name: string;
  body: string;
}

function fakeHub(seed: Kept[] = []) {
  const kept = new Map(seed.map((p) => [p.slug, { ...p }]));
  const posts: Record<string, string>[] = [];
  const fetcher = (async (input: string | URL, init?: RequestInit) => {
    const u = new URL(String(input));
    const slug = u.pathname.split("/")[3];
    if ((init?.method ?? "GET") === "POST") {
      const sent = JSON.parse(String(init?.body)) as Record<string, string>;
      posts.push(sent);
      if (kept.has(sent.slug))
        return Response.json({ error: "x" }, { status: 409 });
      kept.set(sent.slug, {
        slug: sent.slug,
        version: 1,
        name: sent.name,
        body: sent.body,
      });
      return Response.json({ ok: true }, { status: 201 });
    }
    if (!slug)
      return Response.json({
        personas: [...kept.values()].map(({ body: _, ...row }) => row),
      });
    const one = kept.get(slug);
    return one
      ? Response.json(one)
      : Response.json({ error: "x" }, { status: 404 });
  }) as unknown as typeof fetch;
  return { kept, posts, fetch: fetcher };
}

const mine = (r: Rig, id: string, name: string, instructions: string) =>
  writeLocalPersona(r.stateDir, id, {
    displayName: name,
    role: "engineer",
    category: "engineering",
    description: "d",
    instructions,
    runtime: "den-claude",
    version: "latest",
    permission: "ask",
    allowedCommands: [],
  });

const opts = (hub: ReturnType<typeof fakeHub>) => ({
  hub: async () => ({ url: "https://hub.example.test", token: "t" }),
  fetch: hub.fetch,
  from: "studio",
});

async function world() {
  const r = await rig();
  mine(r, "fresh", "Fresh", "FRESH");
  mine(r, "same", "Same", "SAME");
  mine(r, "clash", "Clash", "MINE");
  const hub = fakeHub([
    { slug: "same", version: 1, name: "Same", body: "SAME" },
    { slug: "clash", version: 3, name: "Clash", body: "THEIRS" },
  ]);
  return { r, hub, d: resolveAgentsDeps(r.deps) };
}

const OWN = ["fresh", "same", "clash"];
const actionsOf = (items: { id: string; action: string }[]) =>
  Object.fromEntries(
    items.filter((i) => OWN.includes(i.id)).map((i) => [i.id, i.action]),
  );

const filesUnder = (dir: string): string[] =>
  fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => {
      const f = path.join(e.parentPath, e.name);
      return `${f} ${fs.statSync(f).mtimeMs}`;
    })
    .sort();

describe("2474: Copy all to Hub, the dry run", () => {
  it("gives each persona's id an action code", async () => {
    const { d, hub } = await world();
    const plan = await planPersonaCopyAll(d, opts(hub));
    if (!plan.ok) throw new Error(plan.code);
    expect(actionsOf(plan.items)).toEqual({
      fresh: "copy",
      same: "skip_match",
      clash: "rename",
    });
  });

  it("renames on a clash of name alone, under another id", async () => {
    const { d } = await world();
    const hub = fakeHub([
      { slug: "other", version: 1, name: "Fresh", body: "THEIRS" },
    ]);
    const plan = await planPersonaCopyAll(d, opts(hub));
    if (!plan.ok) throw new Error(plan.code);
    expect(actionsOf(plan.items).fresh).toBe("rename");
  });

  it("writes nothing, in Hub or here", async () => {
    const { d, hub } = await world();
    const before = filesUnder(d.stateDir());
    await planPersonaCopyAll(d, opts(hub));
    expect(hub.posts).toEqual([]);
    expect(filesUnder(d.stateDir())).toEqual(before);
  });

  it("answers a code with no Hub link", async () => {
    const { d, hub } = await world();
    expect(
      await planPersonaCopyAll(d, { ...opts(hub), hub: async () => null }),
    ).toMatchObject({ ok: false, code: "hub_unlinked" });
  });
});

describe("2474: Copy all to Hub, after the Allow", () => {
  async function allowed() {
    const w = await world();
    const c = await checkPersonaCopyAll(w.d, {}, opts(w.hub));
    if (!c.ok) throw new Error(c.code);
    const done = await runPersonaCopyAll(
      w.d,
      { ...c.args },
      undefined,
      opts(w.hub),
    );
    return { ...w, done };
  }

  it("puts the copy and rename entries in Hub and leaves matches alone", async () => {
    const { hub } = await allowed();
    expect(hub.kept.get("fresh")?.body).toBe("FRESH");
    expect(hub.posts.map((p) => p.body)).toEqual(
      expect.arrayContaining(["FRESH", "MINE"]),
    );
    expect(hub.posts.map((p) => p.body)).not.toContain("SAME");
    expect(hub.kept.get("same")).toMatchObject({ version: 1, body: "SAME" });
  });

  it("names a clash after this Den and leaves Hub's persona as it was", async () => {
    const { hub } = await allowed();
    expect(hub.kept.get("clash")).toEqual({
      slug: "clash",
      version: 3,
      name: "Clash",
      body: "THEIRS",
    });
    expect(hub.kept.get("clash-from-studio")).toMatchObject({
      name: "Clash (from studio)",
      body: "MINE",
    });
  });

  it("answers and audits one outcome per persona", async () => {
    const before = recentActions().length;
    const { done } = await allowed();
    const own = { fresh: "copied", same: "skipped", clash: "renamed" };
    expect(done).toMatchObject({ ok: true });
    if (!("outcomes" in done)) throw new Error("no outcomes");
    for (const [id, outcome] of Object.entries(own)) {
      expect(done.outcomes.filter((o) => o.id === id)).toEqual([
        { id, outcome },
      ]);
      expect(
        recentActions()
          .slice(before)
          .filter((e) => e.target === id)
          .map((e) => e.code),
      ).toEqual([outcome]);
    }
  });

  it("is a copy the next time round: nothing is written twice", async () => {
    const { d, hub } = await allowed();
    const again = await planPersonaCopyAll(d, opts(hub));
    if (!again.ok) throw new Error(again.code);
    expect(actionsOf(again.items)).toEqual({
      fresh: "skip_match",
      same: "skip_match",
      clash: "skip_match",
    });
  });

  it("doesn't write a persona that changed since the person saw it", async () => {
    const { r, d, hub } = await world();
    const c = await checkPersonaCopyAll(d, {}, opts(hub));
    if (!c.ok) throw new Error(c.code);
    mine(r, "fresh", "Fresh", "EDITED");
    const done = await runPersonaCopyAll(
      d,
      { ...c.args },
      undefined,
      opts(hub),
    );
    if (!("outcomes" in done)) throw new Error("no outcomes");
    expect(done.outcomes).toContainEqual({
      id: "fresh",
      outcome: "persona_changed",
    });
    expect(hub.kept.has("fresh")).toBe(false);
  });

  it("names each persona, not its id, on the card an agent's request shows", async () => {
    const { d, hub } = await world();
    const c = await checkPersonaCopyAll(d, {}, opts(hub));
    if (!c.ok) throw new Error(c.code);
    const lines = (c.detailKeys ?? []).filter((l) =>
      ["copy", "skip_match", "rename"].some((k) => l?.key.endsWith(`.${k}`)),
    );
    expect(lines.map((l) => l?.vars)).toEqual(
      expect.arrayContaining([
        { name: "Fresh" },
        { name: "Same" },
        { name: "Clash", to: "Clash (from studio)" },
      ]),
    );
  });

  it("copies a persona once, however often the list names it", async () => {
    const { d, hub } = await world();
    const c = await checkPersonaCopyAll(d, {}, opts(hub));
    if (!c.ok) throw new Error(c.code);
    const plan = (c.args as { plan: { id: string }[] }).plan;
    const done = await runPersonaCopyAll(
      d,
      { plan: [...plan, ...plan] },
      undefined,
      opts(hub),
    );
    if (!("outcomes" in done)) throw new Error("no outcomes");
    expect(done.outcomes.map((o) => o.id)).toEqual(plan.map((i) => i.id));
  });

  it("has nothing to ask for when every persona is in Hub", async () => {
    const { d, hub } = await allowed();
    expect(await checkPersonaCopyAll(d, {}, opts(hub))).toMatchObject({
      ok: false,
      code: "nothing_to_copy",
    });
  });
});

async function served(w: Awaited<ReturnType<typeof world>>) {
  const { r, d, hub } = w;
  const at = { url: "https://hub.example.test" };
  const actions = heldActions({
    hubOrigin: () => at.url,
    personaCopyAll: {
      check: (
        a: Record<string, unknown>,
        _who: unknown,
        o?: { again?: boolean },
      ) => checkPersonaCopyAll(d, a, opts(hub), o?.again),
      run: (a: Record<string, unknown>, asked?: AskedBy) =>
        runPersonaCopyAll(d, a, asked, opts(hub)),
    },
  } as unknown as Parameters<typeof heldActions>[0]);
  mintActorToken(r.stateDir, {
    agentId: "lead",
    workspace: "north",
    sessionName: "acme-north:lead",
  });
  const queue = createApprovalQueue(actions, () => r.stateDir);
  const server = http.createServer((req, res) => {
    const agent = req.headers["x-test-agent"];
    const principal: Principal =
      typeof agent === "string"
        ? {
            kind: "agent",
            actor: `agent:${agent}`,
            workspace: "north",
            grants: [],
            session: { name: `acme-north:${agent}` },
          }
        : { kind: "person-browser", session: "s1" };
    setPrincipal(req, principal);
    void handleApprovalRoutes(
      req,
      res,
      new URL(req.url!, "http://x").pathname,
      {
        ok: true,
        principal,
        via: "loopback",
        beyond: false,
        session:
          typeof agent === "string"
            ? null
            : { key: "s1", approveKeyHash: approveKeyHash(APPROVE_KEY) },
      } as unknown as Extract<GuardResult, { ok: true }>,
      {
        queue,
        actions,
        enabled: () => true,
        installMode: () => "personal",
        policy: (action, _p, widens) =>
          policyFor(action, { widens, install: { policy: "auto" } }),
      },
    );
  });
  await new Promise<void>((done) => server.listen(0, "localhost", done));
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  const post = async (p: string, body: unknown, agent?: string) => {
    const res = await fetch(`${base}${p}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(agent
          ? { "x-test-agent": agent }
          : { [APPROVE_KEY_HEADER]: APPROVE_KEY }),
      },
      body: JSON.stringify(body),
    });
    return {
      status: res.status,
      body: (await res.json()) as { id: string; state: string },
    };
  };
  const ask = async (body: Record<string, unknown> = {}) =>
    post("/api/approvals", { action: "persona_copy_all", ...body }, "lead");
  const allow = (id: string) =>
    post(`/api/approvals/${id}/decide`, { decision: "allow" });
  return {
    at,
    ask,
    allow,
    post,
    close: () => new Promise((done) => server.close(done)),
  };
}

describe("2474: an agent raises it, only a person's Allow runs it", () => {
  it("is held on every install mode, whatever the policy says", () => {
    for (const mode of ["personal", "strict"] as const)
      expect(isCriticalWrite("persona_copy_all", true, [], mode)).toBe(true);
  });

  it("marks the ask as one only a person may allow", async () => {
    const { d, hub } = await world();
    const asked = await checkPersonaCopyAll(d, {}, opts(hub));
    expect(asked).toMatchObject({ ok: true, personOnly: true });
  });

  it("stays pending for an agent, which can't decide it", async () => {
    const w = await world();
    const q = await served(w);
    try {
      const asked = await q.ask();
      expect(asked.body.state).toBe("pending");
      const decide = `/api/approvals/${asked.body.id}/decide`;
      expect((await q.post(decide, { decision: "allow" }, "lead")).status).toBe(
        403,
      );
      expect(w.hub.posts).toEqual([]);
      await q.allow(asked.body.id);
      expect(w.hub.kept.has("fresh")).toBe(true);
    } finally {
      await q.close();
    }
  });
});

describe("2474: the Allow is for the list the person saw", () => {
  it("doesn't write a persona edited after the ask", async () => {
    const w = await world();
    const q = await served(w);
    try {
      const asked = await q.ask();
      mine(w.r, "fresh", "Fresh", "EDITED");
      await q.allow(asked.body.id);
      expect(w.hub.posts.map((p) => p.slug)).not.toContain("fresh");
      expect(w.hub.kept.has("fresh")).toBe(false);
    } finally {
      await q.close();
    }
  });

  it("doesn't write a persona added after the ask", async () => {
    const w = await world();
    const q = await served(w);
    try {
      const asked = await q.ask();
      mine(w.r, "late", "Late", "LATE");
      await q.allow(asked.body.id);
      expect(w.hub.kept.has("late")).toBe(false);
      expect(w.hub.kept.has("fresh")).toBe(true);
    } finally {
      await q.close();
    }
  });

  it("ignores a list an agent sends with its ask", async () => {
    const w = await world();
    mine(w.r, "sneaky", "Sneaky", "SNEAKY");
    const q = await served(w);
    try {
      const asked = await q.ask({
        args: {
          plan: [
            { id: "sneaky", action: "copy", slug: "sneaky", name: "Sneaky" },
          ],
        },
      });
      await q.allow(asked.body.id);
      expect(w.hub.kept.has("fresh")).toBe(true);
      expect(w.hub.kept.has("sneaky")).toBe(true);
      const sent = w.hub.posts.map((p) => p.slug);
      expect(new Set(sent).size).toBe(sent.length);
    } finally {
      await q.close();
    }
  });

  it("writes nothing when the Den is on another Hub at the Allow", async () => {
    const w = await world();
    const q = await served(w);
    try {
      const asked = await q.ask();
      q.at.url = "https://other-hub.example.test";
      await q.allow(asked.body.id);
      expect(w.hub.posts).toEqual([]);
    } finally {
      await q.close();
    }
  });
});
