import { afterEach, describe, expect, it } from "@jest/globals";
import {
  drawDevices,
  drawPair,
  drawWaiting,
} from "../../../src/settings/ui/settings-ui-devices.js";
import {
  runtimesAct,
  runtimesShell,
} from "../../../src/settings/ui/settings-ui-runtimes.js";
import { skillPackShell } from "../../../src/settings/ui/settings-ui-gates.js";

type Btn = { label: string; action?: string; href?: string };
type Kit = {
  kind?: string;
  id?: string;
  status?: string;
  error?: string;
  buttons?: Btn[];
  attrs?: Record<string, string>;
  hidden?: Record<string, string>;
  rows?: { title?: string; reason?: string; actions?: Btn[]; name?: string }[];
};
type Hooks = {
  shell: (ctx: unknown, row: unknown) => Promise<Kit | Kit[] | null>;
  act: (action: string, ctx: unknown, el?: unknown) => Promise<boolean>;
};
const realFetch = globalThis.fetch;
const SERVER = "the server's own words";

afterEach(() => {
  globalThis.fetch = realFetch;
});

function answer(body: unknown) {
  globalThis.fetch = (async () => ({
    ok: true,
    json: async () => body,
  })) as unknown as typeof fetch;
}

function ctx(o: { api?: unknown; fail?: unknown } = {}) {
  const calls: { m: string; p: string; b: unknown; h: unknown }[] = [];
  const busy: string[] = [];
  return {
    calls,
    busy,
    data: {},
    workspaces: [],
    shell: {
      t: (k: string) => `t:${k}`,
      configInvalid: () => false,
      api: async (
        m: string,
        p: string,
        b: unknown,
        x?: { headers?: unknown },
      ) => {
        calls.push({ m, p, b, h: x?.headers });
        if (o.fail) throw o.fail;
        return o.api ?? {};
      },
      busyAction: async (
        kind: string,
        run: (h: Record<string, string>) => Promise<unknown>,
      ) => {
        busy.push(kind);
        return run({ "X-Den-Request-Id": "r1" });
      },
    },
  };
}

const list = (r: Kit | Kit[] | null) => (Array.isArray(r) ? r : [r]);

function form(fields: Record<string, string | boolean>) {
  const f = {
    tagName: "FORM",
    elements: {
      namedItem: (n: string) =>
        n in fields
          ? typeof fields[n] === "boolean"
            ? { checked: fields[n] }
            : { value: fields[n] }
          : null,
    },
    querySelector: () => null,
    closest: () => f,
  };
  return f;
}

describe("Access › Waiting devices, signed in", () => {
  const row = { id: "access.waiting", label: "Waiting", description: "d" };
  const waiting = {
    waiting: [
      {
        ref: "w1",
        device: "Firefox on Linux",
        client: "10.0.0.2",
        createdAt: new Date().toISOString(),
      },
    ],
  };

  it("is one row per waiting device: the code, Approve and Deny together", async () => {
    answer(waiting);
    const r = list(await (drawWaiting as unknown as Hooks).shell(ctx(), row));
    expect(r.every(Boolean)).toBe(true);
    expect(r.filter((x) => x?.kind === "list")).toHaveLength(0);
    const forms = r.filter((x) => x?.kind === "form") as unknown as {
      attrs?: Record<string, string>;
      hidden?: Record<string, string>;
      cancel?: { action?: string };
    }[];
    expect(forms).toHaveLength(1);
    expect(forms[0]?.attrs).toEqual({
      "data-den-act": "access.waiting",
      "data-ref": "w1",
      "data-inline": "",
    });
    expect(forms[0]?.hidden).toEqual({ ref: "w1" });
    expect(forms[0]?.cancel?.action).toBe("access.waiting|deny|w1");
  });

  it("with none waiting, is a kit row that says so", async () => {
    answer({ waiting: [] });
    const r = list(await (drawWaiting as unknown as Hooks).shell(ctx(), row));
    expect(r.length).toBeGreaterThan(0);
    expect(r.every(Boolean)).toBe(true);
  });

  it("Approve sends the typed code through the busy pop-up", async () => {
    const c = ctx();
    const ok = await (drawWaiting as unknown as Hooks).act(
      "access.waiting|submit",
      c,
      form({ ref: "w1", code: "k7q-42m" }),
    );
    expect(ok).toBe(true);
    expect(c.busy).toEqual(["decide-allow"]);
    expect(c.calls[0]).toMatchObject({
      m: "POST",
      p: "/api/web/approve",
      b: { ref: "w1", code: "K7Q42M" },
    });
    expect(c.calls[0]?.h).toBeTruthy();
  });

  it("a refused code rejects the save with a plain line", async () => {
    const c = ctx({
      fail: Object.assign(new Error(SERVER), { code: "wrong" }),
    });
    const err = await (drawWaiting as unknown as Hooks)
      .act("access.waiting|submit", c, form({ ref: "w1", code: "AAAAAA" }))
      .catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toBeTruthy();
    expect((err as Error).message).not.toContain(SERVER);
    answer(waiting);
    const r = list(await (drawWaiting as unknown as Hooks).shell(c, row));
    expect(r.find((x) => x?.kind === "form")?.error).toBeUndefined();
  });

  it("a short code rejects before anything is sent", async () => {
    const c = ctx();
    await expect(
      (drawWaiting as unknown as Hooks).act(
        "access.waiting|submit",
        c,
        form({ ref: "w1", code: "AB" }),
      ),
    ).rejects.toThrow();
    expect(c.calls).toEqual([]);
  });

  it("Deny goes through the busy pop-up", async () => {
    const c = ctx();
    const ok = await (drawWaiting as unknown as Hooks).act(
      "access.waiting|deny|w1",
      c,
      null,
    );
    expect(ok).toBe(true);
    expect(c.busy).toEqual(["decide-deny"]);
    expect(c.calls[0]).toMatchObject({ p: "/api/web/deny", b: { ref: "w1" } });
  });
});

describe("Access › Linked devices, signed in with devices", () => {
  const row = { id: "access.devices", label: "Devices", description: "d" };

  it("lists each device with Revoke, and Sign out everywhere", async () => {
    answer({
      sessions: [
        { id: "s1", name: "Safari on macOS", via: "code", current: true },
      ],
    });
    const r = list(await (drawDevices as unknown as Hooks).shell(ctx(), row));
    expect(r.every(Boolean)).toBe(true);
    const l = r.find((x) => x?.kind === "list");
    expect(l?.rows?.[0]?.actions?.map((a) => a.action)).toEqual([
      "access.devices|revoke|s1",
    ]);
    expect(r.find((x) => x?.kind === "form")?.attrs).toEqual({
      "data-den-act": "access.devices",
    });
  });

  it("Revoke goes through the busy pop-up", async () => {
    const c = ctx();
    expect(
      await (drawDevices as unknown as Hooks).act(
        "access.devices|revoke|s1",
        c,
      ),
    ).toBe(true);
    expect(c.busy.length).toBe(1);
    expect(c.calls[0]).toMatchObject({ p: "/api/web/logout", b: { id: "s1" } });
  });
});

describe("Access › Pair a device, with an edge hostname", () => {
  const row = { id: "access.pair", label: "Pair", description: "d" };

  it("is a form to pick the hostname", async () => {
    answer({ hosts: ["den.example.com"] });
    const r = list(await (drawPair as unknown as Hooks).shell(ctx(), row));
    expect(r.every(Boolean)).toBe(true);
    const f = r.find((x) => x?.kind === "form");
    expect(f?.attrs).toEqual({ "data-den-act": "access.pair" });
  });

  it("after Pair, shows the link", async () => {
    const c = ctx({
      api: {
        url: "https://den.example.com/pair/abc",
        expiresAt: new Date(Date.now() + 60000).toISOString(),
      },
    });
    expect(
      await (drawPair as unknown as Hooks).act(
        "access.pair|submit",
        c,
        form({ host: "den.example.com" }),
      ),
    ).toBe(true);
    expect(c.busy.length).toBe(1);
    answer({ hosts: ["den.example.com"] });
    const r = list(await (drawPair as unknown as Hooks).shell(c, row));
    expect(JSON.stringify(r)).toContain("https://den.example.com/pair/abc");
  });
});

describe("This Den › Agents › Runtimes", () => {
  const row = { id: "agents.runtimes", label: "Runtimes" };

  it("with no scope given, is still a kit row", async () => {
    const r = await runtimesShell(
      ctx({ api: { runtimes: [] } }),
      row,
      undefined,
    );
    expect(r).toBeTruthy();
  });

  it("a failed read says the plain line, never the server's text", async () => {
    const r = (await runtimesShell(ctx({ fail: new Error(SERVER) }), row, {
      ws: "",
    })) as Kit;
    expect(r.status).toBe("t:set.ui.rowFailed");
  });

  it("draws a runtime's row with its path", async () => {
    const r = await runtimesShell(
      ctx({
        api: {
          runtimes: [
            { id: "claude", label: "Claude", setting: true, path: "/bin/c" },
          ],
        },
      }),
      row,
      { ws: "north" },
    );
    expect(JSON.stringify(r)).toContain("/bin/c");
  });

  it("a refused path rejects the save with Den's words", async () => {
    const c = ctx({ fail: new Error("That file isn't there.") });
    await expect(
      runtimesAct("agents.runtimes|claude|submit", c, form({ bin: "/x" }), {
        ws: "",
      }),
    ).rejects.toThrow("That file isn't there.");
  });

  it("a saved path resolves", async () => {
    const c = ctx();
    expect(
      await runtimesAct(
        "agents.runtimes|claude|submit",
        c,
        form({ bin: "/usr/bin/claude" }),
        { ws: "" },
      ),
    ).toBe(true);
    expect(c.calls[0]).toMatchObject({
      m: "POST",
      p: "/api/agents/runtimes/claude/path",
      b: { scope: "global", bin: "/usr/bin/claude" },
    });
  });
});

describe("This Den › Agents › pstack", () => {
  it("with no pack in the answer, is a kit row", () => {
    const r = skillPackShell(
      { data: {}, shell: { t: (k: string) => `t:${k}` } },
      { id: "agents.skill_packs.pstack", label: "pstack" },
      "pstack",
    ) as Kit | Kit[];
    expect(list(r).length).toBeGreaterThan(0);
    expect(list(r)[0]?.status).toBe("t:set.ui.rowFailed");
  });
});
