import { afterEach, describe, expect, it } from "@jest/globals";
import { fillStartForm } from "../../../src/ui/server/public/agent-start.js";
import { personaListHtml } from "../../../src/ui/server/public/persona-ui.js";

const g = globalThis as unknown as Record<string, unknown>;
afterEach(() => {
  delete g.window;
});

const noFilter = { q: "", cat: "", src: "" };

describe("2153: with no personas the New agent list offers New persona", () => {
  it("an action, not a filter reset", () => {
    g.window = {};
    const html = personaListHtml(noFilter, [], [], () => "");
    expect(html).toContain('data-empty="personas"');
    expect(html).toContain('data-x="newp"');
    expect(html).not.toContain('data-x="clear"');
  });

  it("filtered to nothing, it still offers to clear the filters", () => {
    g.window = {};
    const html = personaListHtml(
      { ...noFilter, q: "zzz" },
      [{ id: "mine", category: "engineering" }],
      [],
      () => "",
    );
    expect(html).toContain('data-x="clear"');
    expect(html).not.toContain('data-empty="personas"');
  });
});

describe("2153: the project's start form with no personas", () => {
  const noneEl = (personas: Record<string, unknown>[]) => {
    const el = () => ({
      innerHTML: "",
      textContent: "",
      hidden: true,
      disabled: false,
      value: "",
      dataset: {},
      options: [],
      addEventListener: () => undefined,
    });
    const parts: Record<string, ReturnType<typeof el>> = {
      'select[name="persona"]': el(),
      'select[name="runtime"]': el(),
      "[data-no-personas]": el(),
      'button[type="submit"]': el(),
    };
    fillStartForm(
      {
        querySelector: (s: string) => parts[s] ?? null,
        addEventListener: () => undefined,
      },
      { personas, runtimes: [] },
      (k: string) => k,
    );
    return parts["[data-no-personas]"];
  };

  it("shows the way to New persona only when there are none", () => {
    expect(noneEl([]).hidden).toBe(false);
    expect(noneEl([{ id: "mine" }]).hidden).toBe(true);
  });
});
