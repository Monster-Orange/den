import { describe, expect, it } from "@jest/globals";
import { renderHubProject } from "../../../src/settings/ui/settings-ui-projects.js";
import {
  HUB_PICK_HREF,
  hubpUi,
  renderHubLinkAll,
} from "../../../src/settings/ui/settings-ui-hub-project.js";

type Item = { value: string; label: string; hint?: string };
type Button = {
  label: string;
  action?: string;
  href?: string;
  confirm?: unknown;
};
type Row = {
  kind?: string;
  id?: string;
  status?: string;
  help?: string;
  value?: unknown;
  label?: string;
  submit?: string;
  error?: string;
  clearLabel?: string;
  attrs?: Record<string, string>;
  groups?: { label: string; items: Item[] }[];
  buttons?: Button[];
  rows?: { kind: string; name?: string; value?: string }[];
};
type Hooks = {
  shell: (ctx: unknown, row: unknown) => Promise<Row | Row[]>;
  act: (a: string, ctx: unknown, el?: unknown, v?: unknown) => Promise<unknown>;
};
const hp = renderHubProject as unknown as Hooks;
const row = { id: "workspace.hub", label: "Hub project", description: "d" };
const URL = "/api/workspaces/payments/hub-project";
const SERVER = "ECONNREFUSED 10.0.0.3:443 upstream token store";

const PAY = { id: "h1", slug: "pay", name: "Pay" };
const WEB = { id: "h2", slug: "web", name: "web" };

type Call = { m: string; p: string; b?: unknown; busy?: string };

function fake(
  read: unknown,
  o: { failRead?: boolean; failWrite?: boolean } = {},
) {
  const calls: Call[] = [];
  let busy: string | undefined;
  const ctx = {
    workspace: "payments",
    data: {},
    shell: {
      t: (k: string) => `t:${k}`,
      configInvalid: () => false,
      api: async (m: string, p: string, b?: unknown) => {
        if (m === "GET") {
          if (o.failRead) throw new Error(SERVER);
          return read;
        }
        if (o.failWrite) throw new Error(SERVER);
        calls.push({ m, p, b, busy });
        return { ok: true };
      },
      busyAction: async (
        kind: string,
        run: (h: Record<string, string>) => Promise<unknown>,
      ) => {
        busy = kind;
        try {
          return await run({ "x-den-busy": kind });
        } finally {
          busy = undefined;
        }
      },
    },
  };
  return { ctx, calls };
}

const list = (r: Row | Row[]) => (Array.isArray(r) ? r : [r]);
const head = (r: Row | Row[]) => list(r).find((x) => x.id === "workspace.hub")!;
const picker = (r: Row | Row[]) =>
  list(r).find((x) => x.kind === "searchpicker");
const buttons = (r: Row | Row[]) => list(r).flatMap((x) => x.buttons ?? []);
const form = (r: Row | Row[]) => list(r).find((x) => x.kind === "form");
const formEl = (name: string) => ({
  querySelector: (s: string) =>
    s.includes('name="name"') ? { value: name } : null,
  closest: () => null,
});

describe("Settings › a project's Hub project as kit rows", () => {
  it("not connected to Hub: a plain line and Connect to Hub", async () => {
    const { ctx } = fake({ connected: false, project: "payments" });
    const r = await hp.shell(ctx, row);
    expect(head(r).status).toBe("t:hubp.noHub");
    expect(buttons(r)).toEqual([
      { label: "t:hubp.connectBtn", href: "/settings#agents.hub" },
    ]);
    expect(picker(r)).toBeUndefined();
  });

  it("not linked: a search picker over Hub's projects, suggestions first, and Create", async () => {
    const { ctx } = fake({
      connected: true,
      project: "payments",
      name: "Payments",
      suggestions: [{ ...PAY, why: "repo" }],
      projects: [PAY, WEB],
    });
    const r = await hp.shell(ctx, row);
    expect(head(r).status).toBe("t:hubp.notLinked");
    const sp = picker(r)!;
    expect(sp.id).toBe("workspace.hub|pick");
    expect(sp.value).toBeNull();
    expect(sp.groups).toEqual([
      {
        id: "suggested",
        label: "t:hubp.suggested",
        items: [{ value: "h1", label: "Pay", hint: "t:hubp.whyRepo" }],
      },
      {
        id: "others",
        label: "t:hubp.others",
        items: [{ value: "h2", label: "web" }],
      },
    ]);
    const f = form(r)!;
    expect(f.attrs?.["data-den-act"]).toBe("workspace.hub");
    expect(f.submit).toBe("t:hubp.create");
    expect(f.rows![0]).toMatchObject({
      kind: "text",
      name: "name",
      value: "Payments",
    });
  });

  it("no Hub projects: offers Create, without also saying there are none (as 0.4.97)", async () => {
    const { ctx } = fake({
      connected: true,
      project: "payments",
      projects: [],
    });
    const r = await hp.shell(ctx, row);
    expect(picker(r)).toBeUndefined();
    expect(JSON.stringify(r)).not.toContain("t:hubp.none");
    expect(form(r)).toBeDefined();
  });

  it("linked: the picker shows the Hub project, and Unlink asks nothing", async () => {
    const { ctx } = fake({
      connected: true,
      project: "payments",
      hub: PAY,
      projects: [PAY, WEB],
    });
    const r = await hp.shell(ctx, row);
    expect(picker(r)?.value).toBe("h1");
    expect(picker(r)?.clearLabel).toBe("t:hubp.unlink");
    expect(
      picker(r)!.groups!.flatMap((g) => g.items.map((i) => i.value)),
    ).toEqual(["h1", "h2"]);
    const un = buttons(r).find((b) => b.action === "workspace.hub|unlink");
    expect(un?.label).toBe("t:hubp.unlink");
    expect(un?.confirm).toBeUndefined();
    expect(form(r)).toBeUndefined();
  });

  it("choosing saves the link and redraws; Unlink saves none", async () => {
    const { ctx, calls } = fake({ connected: true, project: "payments" });
    expect(await hp.act("workspace.hub|pick", ctx, null, "h2")).toBe(true);
    expect(await hp.act("workspace.hub|unlink", ctx, null)).toBe(true);
    expect(calls).toEqual([
      { m: "PUT", p: URL, b: { hub: "h2" }, busy: "link" },
      { m: "PUT", p: URL, b: { hub: null }, busy: "hub-unlink" },
    ]);
  });

  it.each([
    ["the clear choice", "workspace.hub|pick"],
    ["the Unlink button", "workspace.hub|unlink"],
  ])("%s unlinks at once, and Undo links the one before", async (_, action) => {
    const { ctx, calls } = fake({
      connected: true,
      project: "payments",
      hub: PAY,
    });
    const offered: { run: (h: object) => Promise<unknown> }[] = [];
    const was = hubpUi.undo;
    try {
      hubpUi.undo = (o: (typeof offered)[number]) => void offered.push(o);
      expect(await hp.act(action, ctx, null, null)).toBe(true);
      expect(calls.map((c) => c.b)).toEqual([{ hub: null }]);
      expect(offered).toHaveLength(1);
      await offered[0]!.run({});
      expect(calls.map((c) => c.b)).toEqual([{ hub: null }, { hub: "h1" }]);
    } finally {
      hubpUi.undo = was;
    }
  });

  it("a failed save throws a plain line, never the server's text", async () => {
    const { ctx } = fake({}, { failWrite: true });
    await expect(hp.act("workspace.hub|pick", ctx, null, "h2")).rejects.toThrow(
      "t:set.ui.notSaved",
    );
  });

  it("Create asks Hub through busyAction; an empty name says so", async () => {
    const read = { connected: true, project: "payments", projects: [] };
    const { ctx, calls } = fake(read);
    await expect(
      hp.act("workspace.hub|submit", ctx, formEl("  ")),
    ).rejects.toThrow("t:hubp.nameEmpty");
    expect(calls).toEqual([]);
    expect(form(await hp.shell(ctx, row))?.error).toBeUndefined();
    expect(
      await hp.act("workspace.hub|submit", ctx, formEl("New  one")),
    ).toEqual({ said: "t:hubp.createS", redraw: true });
    expect(calls).toEqual([
      {
        m: "POST",
        p: "/api/workspaces/payments/hub-create",
        b: { name: "New one" },
        busy: "create-hub",
      },
    ]);
  });

  it("Create that Hub refuses rejects with a plain line", async () => {
    const read = { connected: true, project: "payments", projects: [] };
    const { ctx } = fake(read, { failWrite: true });
    const err = await hp
      .act("workspace.hub|submit", ctx, formEl("New"))
      .catch((e: Error) => e);
    expect((err as Error).message).toBe("t:hubp.createF");
  });

  it("asked Hub to create: who allows it, with Allow in Hub for an owner", async () => {
    const { ctx } = fake({
      connected: true,
      project: "payments",
      owner: true,
      create: { name: "Pay", url: "https://hub.example.com/held/1" },
    });
    const r = await hp.shell(ctx, row);
    expect(head(r).status).toBe("t:hubp.asked");
    expect(JSON.stringify(r)).toContain("t:hubp.youAllow");
    expect(buttons(r)).toEqual([
      {
        label: "t:hubp.allowBtn",
        href: "https://hub.example.com/held/1",
        external: true,
      },
    ]);
  });

  it("waiting for a pick, and linked on another Hub", async () => {
    const pick = await hp.shell(
      fake({ connected: true, project: "payments", pick: true }).ctx,
      row,
    );
    expect(head(pick).status).toBe("t:hubp.waiting");
    expect(buttons(pick)[0]?.href).toBe(HUB_PICK_HREF);
    const away = await hp.shell(
      fake({
        connected: true,
        project: "payments",
        projects: [WEB],
        elsewhere: { name: "Old", origin: "https://old.example.com" },
      }).ctx,
      row,
    );
    expect(head(away).status).toBe("t:hubp.elsewhere");
    expect(picker(away)?.value).toBeNull();
    expect(buttons(away).some((b) => b.action === "workspace.hub|unlink")).toBe(
      true,
    );
  });

  it("repos Hub can't see, and a listing error, in plain words", async () => {
    const { ctx } = fake({
      connected: true,
      project: "payments",
      hub: PAY,
      error: SERVER,
      uncovered: [
        {
          repo: "acme/api",
          org: "acme",
          installUrl: "https://github.com/apps/den-hub/installations/new",
        },
      ],
    });
    const r = await hp.shell(ctx, row);
    expect(JSON.stringify(r)).toContain("t:hubp.cantSee");
    expect(JSON.stringify(r)).toContain("t:hubp.failed");
    expect(buttons(r).find((b) => b.label === "t:hubp.giveAccess")?.href).toBe(
      "https://github.com/apps/den-hub/installations/new",
    );
    expect(JSON.stringify(r)).not.toContain(SERVER);
  });

  it("a failed read shows a plain line, never the server's text", async () => {
    const { ctx } = fake(null, { failRead: true });
    const r = await hp.shell(ctx, row);
    expect(head(r).status).toBe("t:hubp.failed");
    expect(JSON.stringify(r)).not.toContain(SERVER);
  });
});

describe("All projects › Hub links: a project's Link form", () => {
  const la = renderHubLinkAll as unknown as Hooks;
  const pick = (hub: string) => ({
    elements: {
      namedItem: (n: string) => (n === "hub" ? { value: hub } : null),
    },
    closest: () => null,
  });

  it("nothing picked rejects with what to do", async () => {
    const { ctx, calls } = fake({});
    await expect(
      la.act("projects.hub|payments|submit", ctx, pick("")),
    ).rejects.toThrow("t:ub.pick");
    expect(calls).toEqual([]);
  });

  it("a link Hub refuses rejects with Den's words", async () => {
    const { ctx } = fake({}, { failWrite: true });
    await expect(
      la.act("projects.hub|payments|submit", ctx, pick("h1")),
    ).rejects.toThrow(SERVER);
  });

  it("a link sends the pick and resolves", async () => {
    const { ctx, calls } = fake({});
    expect(
      await la.act("projects.hub|payments|submit", ctx, pick("h1")),
    ).toEqual({ redraw: true });
    expect(calls).toEqual([
      {
        m: "POST",
        p: "/api/hub/link-suggestions",
        b: { links: [{ project: "payments", hub: "h1" }] },
        busy: "link",
      },
    ]);
  });
});
