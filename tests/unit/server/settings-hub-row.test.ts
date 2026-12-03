import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import { renderHub } from "../../../src/settings/ui/settings-ui-hub-project.js";

type Button = {
  label: string;
  action?: string;
  href?: string;
  primary?: boolean;
  danger?: boolean;
  confirm?: unknown;
};
type Row = {
  kind?: string;
  id?: string;
  status?: string;
  submit?: string;
  attrs?: Record<string, string>;
  buttons?: Button[];
  refresh?: { every?: number };
};
type Hooks = {
  shell: (ctx: unknown, row: unknown) => Promise<Row | Row[]>;
  act: (
    action: string,
    ctx: unknown,
    el?: unknown,
    value?: unknown,
  ) => Promise<boolean>;
};
const hub = renderHub as unknown as Hooks;
const row = { id: "agents.hub", label: "Hub", description: "d" };
const SERVER = "ECONNREFUSED 10.0.0.3:443 upstream token store";

type Call = { method: string; path: string; body?: unknown; busy?: string };

function fake(answers: Record<string, unknown>) {
  const calls: Call[] = [];
  let busy: string | undefined;
  const ctx = {
    data: {},
    shell: {
      t: (k: string) => k,
      configInvalid: () => false,
      api: async (method: string, path: string, body?: unknown) => {
        calls.push({ method, path, body, busy });
        const a = answers[`${method} ${path}`];
        if (a instanceof Error) throw a;
        return typeof a === "function" ? (a as () => unknown)() : a;
      },
      busyAction: async (
        kind: string,
        run: (h: Record<string, string>) => Promise<unknown>,
        o: { onFail?: (e: unknown) => void } = {},
      ) => {
        busy = kind;
        try {
          return await run({ "x-den-busy": kind });
        } catch (e) {
          o.onFail?.(e);
          throw e;
        } finally {
          busy = undefined;
        }
      },
    },
  };
  return { ctx, calls, answers };
}

const list = (r: Row | Row[]) => (Array.isArray(r) ? r : [r]);
const head = (r: Row | Row[]) => list(r).find((x) => x.id === "agents.hub")!;
const buttons = (r: Row | Row[]) => list(r).flatMap((x) => x.buttons ?? []);

const opened: string[] = [];
const g = globalThis as unknown as { window?: unknown };
let had: unknown;

beforeEach(() => {
  opened.length = 0;
  had = g.window;
  g.window = {
    open: (u: string) => {
      opened.push(u);
      return null;
    },
    dispatchEvent: () => true,
  };
});

afterEach(() => {
  g.window = had;
});

describe("Settings › Hub as kit rows", () => {
  it("not connected: a Connect form for Hub's address", async () => {
    const { ctx } = fake({ "GET /api/hub": { configured: false } });
    const r = await hub.shell(ctx, row);
    const form = list(r).find((x) => x.kind === "form");
    expect(form?.attrs?.["data-den-act"]).toBe("agents.hub");
    expect(form?.submit).toBe("set.ui.hub.connect");
    expect(head(r).refresh).toBeUndefined();
  });

  it("not connected: one status line, a docs link, Save beside Connect", async () => {
    const { ctx } = fake({ "GET /api/hub": { configured: false } });
    const r = await hub.shell(ctx, row);
    expect(head(r).status).toBe("set.ui.hub.notConnectedLine");
    expect(buttons(r).some((b) => /docs\/hub\.md$/.test(b.href ?? ""))).toBe(
      true,
    );
    const form = list(r).find((x) => x.kind === "form") as unknown as {
      aside?: unknown;
      cancel?: { action?: string };
      rows: { mono?: boolean }[];
    };
    expect(form.aside).toBeUndefined();
    expect(form.cancel?.action).toBe("agents.hub|save");
    expect(form.rows[0]!.mono).toBeUndefined();
  });

  it("Connect starts the flow, and the row waits for Hub with a live refresh", async () => {
    const f = fake({
      "GET /api/hub": { configured: false },
      "POST /api/hub/connect": {
        ok: true,
        location: "https://hub.example.com/connect?state=s1",
      },
    });
    const el = {
      querySelector: () => ({ value: "https://hub.example.com" }),
    };
    expect(await hub.act("agents.hub|submit", f.ctx, el)).toBe(true);
    const post = f.calls.find((c) => c.path === "/api/hub/connect");
    expect(post?.busy).toBe("connect");
    expect(post?.body).toEqual({ url: "https://hub.example.com" });
    expect(opened).toEqual(["https://hub.example.com/connect?state=s1"]);

    const waiting = await hub.shell(f.ctx, row);
    expect(head(waiting).refresh).toEqual({ every: 2 });
    expect(buttons(waiting).map((b) => b.href)).toContain(
      "https://hub.example.com/connect?state=s1",
    );

    f.answers["GET /api/hub"] = {
      configured: true,
      state: "connected",
      url: "https://hub.example.com",
      team: "Acme",
      connect: { ok: true, message: "Connected", words: { team: "Acme" } },
    };
    const done = await hub.shell(f.ctx, row);
    expect(head(done).refresh).toBeUndefined();
    expect(head(done).status).toContain("hub.justConnected");
  });

  it("a Connect that fails rejects with Den's words", async () => {
    const f = fake({
      "GET /api/hub": { configured: false },
      "POST /api/hub/connect": new Error("Hub didn't answer."),
    });
    const el = { querySelector: () => ({ value: "https://hub.example.com" }) };
    await expect(hub.act("agents.hub|submit", f.ctx, el)).rejects.toThrow(
      "Hub didn't answer.",
    );
    expect(opened).toEqual([]);
  });

  it("Hub's address Save: a bad address rejects before anything is sent", async () => {
    const f = fake({ "GET /api/hub": { configured: false } });
    const el = { querySelector: () => ({ value: "not a url" }) };
    await expect(hub.act("agents.hub|addr|submit", f.ctx, el)).rejects.toThrow(
      "https://",
    );
    expect(f.calls.filter((c) => c.method === "POST")).toEqual([]);
  });

  it("Hub's address Save: an empty address rejects", async () => {
    const f = fake({ "GET /api/hub": { configured: false } });
    const el = { querySelector: () => ({ value: "  " }) };
    await expect(hub.act("agents.hub|addr|submit", f.ctx, el)).rejects.toThrow(
      "addr.empty",
    );
  });

  it("connected: the company in the status, and a Disconnect that asks first", async () => {
    const f = fake({
      "GET /api/hub": {
        configured: true,
        state: "connected",
        url: "https://hub.acme.com",
        team: "Acme",
        role: "owner",
        login: "ward",
      },
      "POST /api/hub/disconnect": { ok: true, message: "Disconnected." },
    });
    const r = await hub.shell(f.ctx, row);
    expect(head(r).status).toContain("Acme");
    expect(head(r).refresh).toBeUndefined();
    const off = buttons(r).find((b) => b.action === "agents.hub|disconnect");
    expect(off?.confirm).toBeTruthy();
    expect(await hub.act("agents.hub|disconnect", f.ctx, {})).toBe(true);
    const post = f.calls.find((c) => c.path === "/api/hub/disconnect");
    expect(post?.busy).toBeTruthy();
    expect(post?.body).toEqual({});
  });

  it("a failed disconnect offers to remove it here anyway", async () => {
    const f = fake({
      "GET /api/hub": { configured: true, state: "connected", team: "Acme" },
      "POST /api/hub/disconnect": new Error("nope"),
    });
    expect(await hub.act("agents.hub|disconnect", f.ctx, {})).toBe(true);
    const r = await hub.shell(f.ctx, row);
    expect(buttons(r).map((b) => b.action)).toContain("agents.hub|force");
  });

  it("a failed read shows a plain line, never the server's words", async () => {
    const { ctx } = fake({ "GET /api/hub": new Error(SERVER) });
    const r = await hub.shell(ctx, row);
    expect(head(r).status).toBe("set.ui.rowFailed");
    expect(JSON.stringify(r)).not.toContain(SERVER);
  });
});
