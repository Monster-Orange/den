import { afterEach, describe, expect, it } from "@jest/globals";
import { permsSection } from "../../../src/ui/server/public/agent-perms.js";
import {
  overrideBody,
  sourceOf,
} from "../../../src/ui/server/public/persona-override.js";
import { personasShell } from "../../../src/ui/server/public/persona-pane.js";

const g = globalThis as unknown as Record<string, unknown>;
afterEach(() => {
  delete g.window;
  delete g.document;
});

const persona = (over: Record<string, unknown> = {}) => ({
  id: "hub.scribe",
  origin: "hub",
  category: "engineering",
  permission: "edits",
  allowedCommands: ["git status"],
  permissionFrom: "hub_default",
  commandsFrom: "hub_default",
  ...over,
});

async function hubRow(p: object, installMode?: string, info: object = {}) {
  const data = {
    installMode,
    personas: [p],
    hub: { state: "ok", company: "acme", personas: { "hub.scribe": info } },
  };
  g.window = {
    denShell: { t: (key: string) => key, api: async () => data },
  };
  g.document = { querySelector: () => ({}) };
  const rows = (await personasShell({}, undefined)) as {
    id: string;
    rows?: { badges: string[]; extra: string }[];
  }[];
  return rows.find((r) => r.id === "agents.personas|hub")!.rows![0];
}

const fromOf = (badges: string[]) =>
  /data-chip="source" data-from="(\w+)"/.exec(badges.join(""))?.[1];

describe("2437: a Hub persona's row says where its mode and commands came from", () => {
  it.each([
    ["hub_default", {}],
    ["local", { permissionFrom: "override" }],
    ["local", { commandsFrom: "override" }],
    ["hub_strict", { permissionFrom: "hub_strict", permissionLocked: true }],
    ["hub_strict", { permissionFrom: undefined, permissionLocked: true }],
  ])("%s", async (from, over) => {
    const row = await hubRow(persona(over));
    expect(fromOf(row.badges)).toBe(from);
  });

  it("under strict the reason is on the row, not only a tooltip", async () => {
    const strict = await hubRow(persona({ permissionLocked: true }));
    expect(strict.extra).toContain('data-why="strict_locked"');
    const open = await hubRow(persona());
    expect(open.extra).not.toContain("data-why");
  });

  it("a local change shows what applies now, not the old Allow", async () => {
    const row = await hubRow(persona({ permissionFrom: "override" }));
    expect(row.extra).toContain('data-now="local"');
    expect(row.extra).not.toContain("data-ask");
    expect(row.extra).toContain("data-hubs");
    const hubs = await hubRow(persona());
    expect(hubs.extra).not.toContain('data-now="local"');
    expect(hubs.extra).not.toContain("data-hubs");
  });

  it("says when Hub asks for more than this Den's default mode", async () => {
    const strict = persona({
      permissionLocked: true,
      hubLock: { mode: "all", commands: false, allowed: true },
    });
    const more = await hubRow(strict, "edits");
    expect(more.extra).toContain('data-why="hub_wants_more"');
    for (const install of ["all", undefined]) {
      const row = await hubRow(strict, install);
      expect(row.extra).not.toContain("hub_wants_more");
    }
  });

  it("before the Allow says it waits, not Hub default", async () => {
    const ask = { mode: "auto", allowedCommands: [], allowed: false };
    const row = await hubRow(persona(), undefined, { ask });
    expect(fromOf(row.badges)).toBe("waiting");
    expect(row.extra).toContain('data-ask="waiting"');
  });

  it("no source on a persona Hub sends no mode or commands for", () => {
    expect(
      sourceOf(persona({ permissionFrom: undefined, commandsFrom: undefined })),
    ).toBeNull();
  });
});

describe("2437: saving a local change sends only what is local", () => {
  const same = { permission: "edits", allowedCommands: ["git status"] };

  it("sends nothing when nothing changed", () => {
    expect(overrideBody(persona(), same)).toBeNull();
  });

  it("sends only the changed value, so the other keeps following Hub", () => {
    expect(overrideBody(persona(), { ...same, permission: "auto" })).toEqual({
      permission: "auto",
    });
    expect(overrideBody(persona(), { ...same, allowedCommands: [] })).toEqual({
      allowedCommands: [],
    });
  });

  it("keeps an earlier local value when another one changes", () => {
    const p = persona({ permissionFrom: "override" });
    expect(overrideBody(p, { ...same, allowedCommands: ["ls"] })).toEqual({
      permission: "edits",
      allowedCommands: ["ls"],
    });
  });
});

describe("2437: an agent's details say where each value came from", () => {
  it("one line for the mode, one for the commands", () => {
    g.window = { denShell: { t: (key: string) => key } };
    const html = permsSection({
      hubPermissions: {
        mode: { value: "auto", from: "hub_strict" },
        commands: { value: ["<ls>"], from: "local" },
      },
    });
    expect(html).toContain('data-perm="mode" data-from="hub_strict"');
    expect(html).toContain('data-perm="commands" data-from="local"');
    expect(html).not.toContain("<ls>");
    expect(permsSection({ lastPrompt: null })).toBe("");
  });
});
