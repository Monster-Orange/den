import { afterEach, describe, expect, it } from "@jest/globals";
import { fillStartForm } from "../../../src/ui/server/public/agent-start.js";
import {
  ORIGINS,
  originBadge,
  personasShell,
} from "../../../src/ui/server/public/persona-ui.js";

const g = globalThis as unknown as Record<string, unknown>;
afterEach(() => {
  delete g.window;
  delete g.document;
});

const t = (key: string) => key;

function el() {
  return {
    innerHTML: "",
    textContent: "",
    hidden: true,
    disabled: false,
    value: "",
    dataset: {} as Record<string, string>,
    options: [] as { value: string; disabled?: boolean }[],
    addEventListener: () => undefined,
  };
}

function startForm(personas: Record<string, unknown>[]) {
  const parts: Record<string, ReturnType<typeof el>> = {
    'select[name="persona"]': el(),
    'select[name="runtime"]': el(),
    "[data-persona-help]": el(),
    "[data-hub-personas]": el(),
    "[data-runtime-ready]": el(),
    'button[type="submit"]': el(),
  };
  const form = {
    querySelector: (s: string) => parts[s] ?? null,
    addEventListener: () => undefined,
  };
  const ps = parts['select[name="persona"]'];
  ps.value = String(personas[0]?.id ?? "");
  fillStartForm(
    form,
    {
      personas,
      runtimes: [{ id: "den-claude", default: true, available: true }],
    },
    t,
  );
  return {
    options: ps.innerHTML,
    none: parts["[data-hub-personas]"],
    go: parts['button[type="submit"]'],
  };
}

const mine = { id: "planner", origin: "local" };
const shared = { id: "hub.scribe", origin: "hub", displayName: "Scribe (Hub)" };

describe("2152: the start picker and Hub personas", () => {
  it("says there are none from Hub, and leaves the person's own startable", () => {
    const f = startForm([mine]);
    expect(f.none.hidden).toBe(false);
    expect(f.none.textContent).toBe("pe.noHub");
    expect(f.go.disabled).toBe(false);
  });

  it("with a Hub persona: no such note, and it is offered by its name", () => {
    const f = startForm([mine, shared]);
    expect(f.none.hidden).toBe(true);
    expect(f.options).toContain('value="hub.scribe"');
    expect(f.options).toContain(">Scribe (Hub)<");
  });

  it("no personas at all: nothing to start, no throw", () => {
    const f = startForm([]);
    expect(f.none.hidden).toBe(false);
    expect(f.go.disabled).toBe(true);
  });
});

describe("2152: Settings, Personas", () => {
  const head = async (personas: Record<string, unknown>[]) => {
    g.window = { denShell: { api: async () => ({ personas }) } };
    g.document = { querySelector: () => ({}) };
    const [row] = await personasShell({}, undefined);
    return row;
  };

  it("hub is a source of its own", () => {
    g.window = {};
    expect(ORIGINS).toContain("hub");
    expect(originBadge(shared)).toContain("src-hub");
  });

  it("says when none come from Hub, and keeps New persona there", async () => {
    const row = await head([]);
    expect(row).toMatchObject({
      id: "agents.personas",
      status: "pe.noHub",
      buttons: [{ action: "agents.personas|new" }],
    });
  });

  it("says nothing when Hub offers some", async () => {
    const row = await head([
      { ...shared, category: "engineering", role: "reviewer" },
    ]);
    expect(row).toMatchObject({ status: "" });
  });
});
