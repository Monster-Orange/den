import { describe, expect, it } from "@jest/globals";
import { renderRotation } from "../../../src/settings/ui/settings-ui-hub-project.js";
import { enText } from "./helpers/en-catalog.js";
import { AGENT_ROWS } from "../../../src/settings/ui/settings-rows-agents.js";

type Item = { value: string; label: string; hint?: string };
type Row = {
  kind?: string;
  id?: string;
  label?: string;
  status?: string;
  value?: unknown;
  placeholder?: string;
  groups?: { label: string; items: Item[] }[];
  options?: { value: string; label: string }[];
  rows?: { title: string; actions?: { label: string; action?: string }[] }[];
  empty?: string;
};
type Hooks = {
  shell: (ctx: unknown, row: unknown) => Promise<Row | Row[]>;
  act: (a: string, ctx: unknown, el?: unknown, v?: unknown) => Promise<unknown>;
};
const rot = renderRotation as unknown as Hooks;
const row = { id: "agents.rotation", label: "Rotation", description: "d" };
const SERVER = "EACCES /home/x/.den/config.yml: rotation.on_due must be";

const BODY = {
  install: { on_due: "ask" },
  org: {},
  defaults: { after_compactions: 3, on_due: "auto", on_pr_merged: true },
  overrides: { agent: { a1: { on_due: "off" } } },
  choices: {
    agents: [{ id: "a1", name: "Ada", workspace: "den", state: "idle" }],
    personas: [{ id: "p1", name: "Rev", category: "review" }],
    workspaces: [{ id: "den", name: "Den" }],
    services: [],
  },
};

function fake(o: { read?: unknown; failRead?: boolean; failPut?: boolean }) {
  const puts: unknown[] = [];
  const ctx = {
    data: {},
    shell: {
      t: (k: string) => `t:${k}`,
      configInvalid: () => false,
      api: async (m: string, p: string, b?: unknown) => {
        if (m === "GET") {
          if (o.failRead) throw new Error(SERVER);
          return o.read ?? BODY;
        }
        if (o.failPut) throw new Error(SERVER);
        puts.push({ m, p, b });
        return { ok: true };
      },
      busyAction: (_k: string, run: (h: unknown) => unknown) => run({}),
    },
  };
  return { ctx, puts };
}

const list = (r: Row | Row[]) => (Array.isArray(r) ? r : [r]);
const byId = (r: Row | Row[], id: string) => list(r).find((x) => x.id === id);

describe("Settings › Rotation as kit rows", () => {
  it("draws this install's values, the overrides and a search picker for a new one", async () => {
    const { ctx } = fake({});
    await rot.act("agents.rotation|for", ctx, null, null);
    const r = await rot.shell(ctx, row);
    expect(list(r)[0]).toMatchObject({ kind: "action", id: "agents.rotation" });
    expect(byId(r, "agents.rotation|on_due")).toMatchObject({
      kind: "picker",
      value: "ask",
    });
    expect(byId(r, "agents.rotation|on_pr_merged")?.value).toBe("");
    expect(byId(r, "agents.rotation|after_compactions")).toMatchObject({
      kind: "text",
      value: "",
    });
    const ov = byId(r, "agents.rotation|overrides")!;
    expect(ov.kind).toBe("list");
    expect(ov.rows).toHaveLength(1);
    expect(ov.rows![0]!.title).toBe("Ada (den)");
    expect(ov.rows![0]!.actions![0]!.action).toBe(
      "agents.rotation|clear|agent|on_due|a1",
    );
    const sp = byId(r, "agents.rotation|for")!;
    expect(sp.kind).toBe("searchpicker");
    expect(sp.value).toBeNull();
    const labels = sp.groups!.map((g) => g.label);
    expect(labels).toEqual([
      "Agent",
      "Persona in a project",
      "Persona",
      "Project",
    ]);
    expect(sp.groups![0]!.items[0]).toMatchObject({
      value: "agent:a1",
      label: "Ada",
    });
    expect(sp.groups![1]!.items[0]!.value).toBe("persona-workspace:p1@den");
    expect(byId(r, "agents.rotation|ov|on_due")).toBeUndefined();
  });

  it("choosing a target shows its values; a change saves an override for it", async () => {
    const { ctx, puts } = fake({});
    expect(
      await rot.act("agents.rotation|for", ctx, null, "agent:a1"),
    ).not.toBe(false);
    expect(puts).toEqual([]);
    const r = await rot.shell(ctx, row);
    expect(byId(r, "agents.rotation|for")?.value).toBe("agent:a1");
    expect(byId(r, "agents.rotation|ov|on_due")?.value).toBe("off");
    expect(byId(r, "agents.rotation|ov|after_compactions")?.value).toBe("");
    await rot.act("agents.rotation|ov|on_due", ctx, null, "ask");
    await rot.act("agents.rotation|ov|after_compactions", ctx, null, "never");
    expect(puts).toEqual([
      {
        m: "PUT",
        p: "/api/agents/rotation",
        b: { scope: "agent", target: "a1", key: "on_due", value: "ask" },
      },
      {
        m: "PUT",
        p: "/api/agents/rotation",
        b: {
          scope: "agent",
          target: "a1",
          key: "after_compactions",
          value: "never",
        },
      },
    ]);
  });

  it("Clear on the picker drops the target; inherit and Clear save null", async () => {
    const { ctx, puts } = fake({});
    await rot.act("agents.rotation|for", ctx, null, "agent:a1");
    await rot.act("agents.rotation|for", ctx, null, null);
    const r = await rot.shell(ctx, row);
    expect(byId(r, "agents.rotation|for")?.value).toBeNull();
    expect(byId(r, "agents.rotation|ov|on_due")).toBeUndefined();
    await rot.act("agents.rotation|on_due", ctx, null, "");
    await rot.act("agents.rotation|after_compactions", ctx, null, "5");
    await rot.act("agents.rotation|clear|agent|on_due|a1", ctx, null);
    expect(puts.map((p) => (p as { b: unknown }).b)).toEqual([
      { scope: "install", key: "on_due", value: null },
      { scope: "install", key: "after_compactions", value: 5 },
      { scope: "agent", target: "a1", key: "on_due", value: null },
    ]);
  });

  it("a failed save throws a plain line, never the server's text", async () => {
    const { ctx } = fake({ failPut: true });
    let said = "";
    try {
      await rot.act("agents.rotation|on_due", ctx, null, "off");
    } catch (e) {
      said = (e as Error).message;
    }
    expect(said).toBeTruthy();
    expect(said).not.toContain(SERVER);
  });

  it("a failed read shows a plain line, never the server's text", async () => {
    const { ctx } = fake({ failRead: true });
    const r = await rot.shell(ctx, row);
    expect(list(r)).toHaveLength(1);
    expect(list(r)[0]!.status).toBe(enText("set.ui.rot.loadFailed"));
    expect(JSON.stringify(r)).not.toContain(SERVER);
  });
});

describe("Settings › Rotation: the context size and daily hour rows", () => {
  const keys = ["after_context_tokens", "daily_hour"];

  it("draws both as text rows with this install's value", async () => {
    const { ctx } = fake({
      read: { ...BODY, install: { after_context_tokens: 90000 } },
    });
    const r = await rot.shell(ctx, row);
    expect(byId(r, "agents.rotation|after_context_tokens")).toMatchObject({
      kind: "text",
      value: "90000",
    });
    expect(byId(r, "agents.rotation|daily_hour")).toMatchObject({
      kind: "text",
      value: "",
    });
  });

  it.each(keys)("saves %s to the install", async (k) => {
    const { ctx, puts } = fake({});
    await rot.act(`agents.rotation|${k}`, ctx, null, "21");
    expect(puts).toMatchObject([
      { b: { scope: "install", key: k, value: 21 } },
    ]);
  });

  it("is found by rotate, context and session", () => {
    const found = AGENT_ROWS.find((x) => x.id === "agents.rotation")!;
    expect(found.keywords).toEqual(
      expect.arrayContaining(["rotate", "context", "session"]),
    );
  });
});
