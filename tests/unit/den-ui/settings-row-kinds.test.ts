import { describe, expect, it } from "@jest/globals";
import { settingsShellHtml } from "../../../packages/den-ui/src/settings-shell.js";

type Spec = Parameters<typeof settingsShellHtml>[0];
const shell = (rows: unknown[]) =>
  settingsShellHtml({ kind: "settings", title: "Settings", base: "/", closeHref: "/", panes: [{ id: "p", title: "P", rows }] } as unknown as Spec);
const rowOf = (h: string, id: string) => {
  const at = h.indexOf(`data-entry="${id}"`);
  return h.slice(h.lastIndexOf("<div", at), h.indexOf('data-entry="', at + 12) > 0 ? h.indexOf('data-entry="', at + 12) : undefined);
};

describe("den-ui settings rows: a live row", () => {
  it("marks a row the kit refreshes, on a timer and on a window event", () => {
    const h = shell([{ kind: "action", id: "pair", label: "Pairing", status: "Waiting", refresh: { every: 5, on: "den:pair" }, buttons: [] }]);
    expect(rowOf(h, "pair")).toMatch(/<div class="dn-k dn-k-action" data-dn-row="action" data-entry="pair" data-dn-every="5" data-dn-on="den:pair">/);
  });

  it("leaves rows without refresh unmarked, and drops a bad interval or event name", () => {
    const h = shell([
      { kind: "action", id: "a", label: "A", buttons: [] },
      { kind: "action", id: "b", label: "B", refresh: { every: 0.1, on: 'x" onload="y' }, buttons: [] },
    ]);
    expect(rowOf(h, "a")).not.toContain("data-dn-every");
    expect(rowOf(h, "b")).toContain('data-dn-every="1"');
    expect(rowOf(h, "b")).not.toContain("data-dn-on");
  });
});

describe("den-ui settings rows: order", () => {
  const h = shell([
    { kind: "order", id: "order", label: "Project order", help: "Top comes first.", reset: { label: "Reset to A–Z" },
      items: [{ value: "north", label: "North" }, { value: "billing", label: "Billing", hint: "paused" }, { value: "x<y", label: "X <y>" }] },
  ]);
  const row = rowOf(h, "order");
  const btns = (v: string) => {
    const li = row.slice(row.indexOf(`data-v="${v}"`), row.indexOf("</li>", row.indexOf(`data-v="${v}"`)));
    return [...li.matchAll(/<button[^>]*>/g)].map((m) => m[0]);
  };

  it("draws the items as an ordered list in the given order", () => {
    expect(row).toMatch(/data-dn-row="order"/);
    expect(row).toMatch(/<ol class="den-lrows dn-k-ord" aria-label="Project order">/);
    expect([...row.matchAll(/data-v="([^"]*)"/g)].map((m) => m[1])).toEqual(["north", "billing", "x&lt;y"]);
    expect(row).toContain("X &lt;y&gt;");
    expect(row).toContain("paused");
  });

  it("gives each item Up and Down named for it, and disables the ends", () => {
    expect(btns("north")[0]).toMatch(/data-dn-action="move-up"[^>]*aria-label="Move North up"[^>]*disabled/);
    expect(btns("north")[1]).not.toContain("disabled");
    expect(btns("billing").join("")).not.toContain("disabled");
    expect(btns("x&lt;y")[1]).toMatch(/aria-label="Move X &lt;y&gt; down"[^>]*disabled/);
  });

  it("draws reset as an action the page handles", () => {
    expect(row).toMatch(/<button type="button"[^>]*data-dn-action="order\|reset"[^>]*>Reset to A–Z<\/button>/);
  });
});

describe("den-ui settings rows: a password text row", () => {
  const inputOf = (h: string, id: string) => h.match(new RegExp(`<input[^>]*id="${id}-in?"[^>]*>`))?.[0] ?? "";

  it("draws dots, no autocomplete and never the value, saving through onChange", () => {
    const h = shell([{ kind: "text", id: "tok", label: "Sign-in token", type: "password", value: "s3cret-value", placeholder: "Set" }]);
    const i = inputOf(h, "tok");
    expect(i).toMatch(/type="password"/);
    expect(i).toMatch(/autocomplete="off"/);
    expect(h).not.toContain("s3cret-value");
  });

  it("does the same inside a posting form", () => {
    const h = shell([{ kind: "text", id: "tok2", label: "Sign-in token", type: "password", value: "s3cret-value", form: { action: "/x" } }]);
    const i = inputOf(h, "tok2");
    expect(i).toMatch(/type="password"/);
    expect(i).toMatch(/autocomplete="off"/);
    expect(h).not.toContain("s3cret-value");
  });
});

describe("den-ui settings rows: button sizes", () => {
  const classesOf = (h: string, label: string) => h.match(new RegExp(`<(?:button|a)[^>]*class="([^"]*)"[^>]*>${label}</(?:button|a)>`))?.[1] ?? "missing";
  const h = shell([
    { kind: "action", id: "gh", label: "GitHub", buttons: [{ label: "Link", primary: true, action: "gh|link" }, { label: "Docs", href: "/docs" }, { label: "Forget", form: { action: "/f" } }] },
    { kind: "text", id: "lst", label: "List", value: "a", form: { action: "/l" }, save: "Save list" },
    { kind: "form", id: "chk", label: "Check", submit: "Check and save", form: { action: "/c" }, rows: [] },
    { kind: "list", id: "rows", label: "Rows", rows: [{ id: "r1", title: "One", actions: [{ label: "Remove", action: "rm" }] }] },
  ]);

  it("draws action-row and form-submit buttons at the default size", () => {
    for (const label of ["Link", "Docs", "Forget", "Save list", "Check and save"]) expect(classesOf(h, label).split(" ")).not.toContain("sm");
  });

  it("keeps list-row actions compact", () => {
    expect(classesOf(h, "Remove").split(" ")).toContain("sm");
  });
});
