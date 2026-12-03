import { describe, expect, it } from "@jest/globals";
import { readFileSync } from "node:fs";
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

describe("den-ui settings rows: swatch", () => {
  const sw = (value: string | null) =>
    rowOf(
      shell([{ kind: "swatch", id: "colour", label: "Colour", help: "Shown on the project's tab.", value, auto: { label: "Automatic (Teal)", value: "teal" },
        options: [{ value: "teal", label: "Teal" }, { value: "rose", label: "Rose" }, { value: 'x"); background:url(evil', label: "Bad" }] }]),
      "colour",
    );
  const radios = (h: string) => [...h.matchAll(/<input type="radio"[^>]*>/g)].map((m) => m[0]);

  it("draws a radio group, the automatic choice first, each colour from its token", () => {
    const h = sw("rose");
    expect(h).toMatch(/data-dn-row="swatch"/);
    expect(h).toMatch(/role="radiogroup" aria-label="Colour"/);
    expect(radios(h).map((r) => r.match(/value="([^"]*)"/)?.[1])).toEqual(["", "teal", "rose"]);
    expect(h).toContain("var(--pc-teal)");
    expect(h).toContain("var(--pc-rose)");
    expect(h).not.toContain("evil");
  });

  it("checks the chosen colour and names it next to the label", () => {
    const h = sw("rose");
    expect(radios(h).filter((r) => r.includes(" checked")).map((r) => r.match(/value="([^"]*)"/)?.[1])).toEqual(["rose"]);
    expect(h).toMatch(/class="dn-k-sw-now"[^]*Rose/);
  });

  it("checks Automatic when the value is null", () => {
    const h = sw(null);
    expect(radios(h).filter((r) => r.includes(" checked")).map((r) => r.match(/value="([^"]*)"/)?.[1])).toEqual([""]);
    expect(h).toMatch(/class="dn-k-sw-now"[^]*Automatic \(Teal\)/);
  });

  it("names every swatch for screen readers", () => {
    expect(sw("rose")).toMatch(/<span class="dn-k-sw-l">Rose<\/span>/);
  });
});

describe("den-ui settings shell: opened at a named pane", () => {
  const draw = (named?: boolean) =>
    settingsShellHtml({ kind: "settings", title: "Settings", base: "/", closeHref: "/", current: "p", named, panes: [{ id: "p", title: "P", rows: [] }] } as unknown as Spec);

  it("passes named through, so a phone opens on the pane", () => {
    expect(draw(true)).toContain("dn-at-pane");
    expect(draw()).not.toContain("dn-at-pane");
  });
});

describe("den-ui settings rows: search-picker", () => {
  const groups = [
    { id: "a", label: "Agents", tag: "agent", items: [{ value: "app-kit", label: "App Kit", hint: "be-dev" }, { value: "lane-5", label: "Lane 5" }] },
    { id: "p", label: "People", items: [{ value: "ward", label: "Ward <W>" }] },
  ];
  const sp = (value: string | null, more: Record<string, unknown> = {}) =>
    rowOf(shell([{ kind: "searchpicker", id: "target", label: "Rotation target", value, groups, placeholder: "Find an agent", ...more }]), "target");

  it("shows the chosen item, with Change and Clear", () => {
    const h = sp("app-kit");
    expect(h).toMatch(/data-dn-row="searchpicker"/);
    expect(h).toMatch(/class="dn-k-sp-now"[^>]*>[^]*App Kit[^]*be-dev/);
    expect(h).toMatch(/<button type="button" class="[^"]*dn-k-mp-add"[^>]*aria-expanded="false"[^>]*>Change<\/button>/);
    expect(h).toMatch(/<button type="button" class="[^"]*dn-k-sp-clear"[^>]*>Clear<\/button>/);
  });

  it("offers Choose and no Clear when nothing is chosen, and shows the empty words", () => {
    const h = sp(null, { empty: "No target" });
    expect(h).toMatch(/>Choose<\/button>/);
    expect(h).not.toContain("dn-k-sp-clear");
    expect(h).toMatch(/class="dn-k-sp-now[^"]*"[^>]*>No target</);
  });

  it("lists every group's items in one filterable list, the chosen one marked, all escaped", () => {
    const h = sp("lane-5", { clearLabel: "No target" });
    expect([...h.matchAll(/class="dn-k-mp-opt"[^>]*data-v="([^"]*)"/g)].map((m) => m[1])).toEqual(["app-kit", "lane-5", "ward"]);
    expect(h).toMatch(/data-v="lane-5"[^>]*aria-current="true"/);
    expect(h).not.toMatch(/aria-disabled/);
    expect(h).toContain("Ward &lt;W&gt;");
    expect(h).toMatch(/placeholder="Find an agent"/);
    expect(h).toMatch(/>No target<\/button>/);
  });
});

describe("den-ui settings rows: a form row's save line", () => {
  const forms = (saved?: unknown, rowSaved?: boolean) =>
    settingsShellHtml({ kind: "settings", title: "Settings", base: "/", closeHref: "/", current: "p", saved, panes: [{ id: "p", title: "P", rows: [
      { kind: "form", id: "one", label: "One", action: "/one", saveState: "k-one", saved: rowSaved, rows: [] },
      { kind: "form", id: "two", label: "Two", action: "/two", rows: [] },
    ] }] } as unknown as Spec);
  const lineOf = (h: string, id: string) => {
    const f = h.slice(h.indexOf(`data-entry="${id}"`), h.indexOf("</form>", h.indexOf(`data-entry="${id}"`)));
    return f.match(/<span class="dn-k-state"[^>]*>/)?.[0] ?? "missing";
  };

  it("draws a polite status line in every form row", () => {
    for (const id of ["one", "two"]) expect(lineOf(forms(), id)).toMatch(/role="status" aria-live="polite"/);
    expect(lineOf(forms(), "one")).not.toContain("data-dn-said");
  });

  it("starts a form at Saved when the spec names it, by id or save key, or names them all", () => {
    expect(lineOf(forms("k-one"), "one")).toContain('data-dn-said="saved"');
    expect(lineOf(forms("k-one"), "two")).not.toContain("data-dn-said");
    expect(lineOf(forms("two"), "two")).toContain('data-dn-said="saved"');
    expect(lineOf(forms(true), "one")).toContain('data-dn-said="saved"');
    expect(lineOf(forms(true), "two")).toContain('data-dn-said="saved"');
    expect(lineOf(forms(undefined, true), "one")).toContain('data-dn-said="saved"');
  });
});

describe("den-ui settings rows: form status, list labelHidden and more", () => {
  it("draws a form's status after its help and before its fields", () => {
    const h = shell([{ kind: "form", id: "addr", label: "Address", help: "Where Den answers.", status: "Set: den.example", action: "/a", rows: [{ kind: "text", id: "host", label: "Host" }] }]);
    const help = h.indexOf("Where Den answers."), st = h.indexOf('<p class="dn-k-status" role="status">Set: den.example</p>'), field = h.indexOf('name="host"');
    expect(st).toBeGreaterThan(help);
    expect(field).toBeGreaterThan(st);
  });

  it("hides a list's label but keeps it as the list's name", () => {
    const h = rowOf(shell([{ kind: "list", id: "ag", label: "Agents", labelHidden: true, help: "Who works here.", rows: [{ id: "a", title: "A" }] }]), "ag");
    expect(h).not.toContain('<span class="dn-k-l">Agents</span>');
    expect(h).toContain('aria-label="Agents"');
    expect(h).toContain("Who works here.");
  });

  it("draws a list's next-step link after the rows or the empty line, with ↗ when it leaves", () => {
    const more = { label: "Change in Workflow", href: "/p/den/workflow?x=1&y=2", external: true, attrs: { "data-k": "w", onclick: "bad" } };
    const empty = rowOf(shell([{ kind: "list", id: "ag", label: "Agents", rows: [], empty: "No agent may approve work.", more }]), "ag");
    expect(empty).toMatch(/No agent may approve work\.<\/p><a class="dn-k-more" href="\/p\/den\/workflow\?x=1&amp;y=2" data-k="w">Change in Workflow ↗<\/a>/);
    expect(empty).not.toContain("onclick");
    const rows = rowOf(shell([{ kind: "list", id: "ag", label: "Agents", rows: [{ id: "a", title: "A" }], more: { label: "All agents", href: "/agents" } }]), "ag");
    expect(rows).toMatch(/<\/ul><a class="dn-k-more" href="\/agents">All agents<\/a>/);
  });
});

describe("den-ui settings contract: one file both products run", () => {
  it("is exported from the package and shares the shell's checks", async () => {
    const pkg = JSON.parse(readFileSync("packages/den-ui/package.json", "utf8"));
    expect(pkg.exports["./settings-contract"]).toBe("./src/settings-contract.js");
    const c = await import("../../../packages/den-ui/src/settings-contract.js");
    expect(typeof c.settingsContract).toBe("function");
    expect(typeof c.expectSettingsContract).toBe("function");
    const s = await import("../../../packages/den-ui/src/settings-shell.js");
    expect(s.SHELL_KINDS).toEqual(expect.arrayContaining(["form", "order", "swatch", "searchpicker"]));
  });
});

describe("den-ui form dialog: groups stack at every width", () => {
  it("never wraps a form's groups side by side", () => {
    const css = readFileSync("packages/den-ui/src/settings-shell.css", "utf8");
    expect(css).toMatch(/\.dn-k-form \{[^}]*flex-wrap: nowrap;/);
    expect(css).toMatch(/\.dn-k-form > \.dn-k-fg \{ flex: none; \}/);
  });
});

describe("den-ui settings rows: an action row that failed", () => {
  it("says its status as an alert, so the contract sees it", () => {
    const failed = rowOf(shell([{ kind: "action", id: "x", label: "Hub", status: "Couldn't load this setting.", failed: true, buttons: [] }]), "x");
    expect(failed).toContain('<span class="dn-k-status dn-k-failed" role="alert">Couldn&#39;t load this setting.</span>');
    const fine = rowOf(shell([{ kind: "action", id: "x", label: "Hub", status: "Linked.", buttons: [] }]), "x");
    expect(fine).toContain('<span class="dn-k-status" role="status">Linked.</span>');
  });
});

describe("den-ui settings rows: a row that posts its own form has a save line", () => {
  const line = '<span class="dn-k-state" role="status" aria-live="polite" data-lang="en"';
  const formOf = (h: string) => h.slice(h.indexOf("<form"), h.indexOf("</form>") + 7);
  it("a picker that posts on change", () => {
    const f = formOf(rowOf(shell([{ kind: "picker", id: "cm", label: "Commenting", value: "now", form: { action: "/t/prefs/cm" }, options: [{ value: "now", label: "Send each comment now" }, { value: "review", label: "Add to a review" }] }]), "cm"));
    expect(f).toContain(`${line}></span></form>`);
  });
  it("a text row that posts with Save", () => {
    const f = formOf(rowOf(shell([{ kind: "text", id: "tz", label: "Time zone", value: "UTC", form: { action: "/t/prefs/tz" } }]), "tz"));
    expect(f).toContain(`${line}></span></form>`);
  });
  it("saved: true starts it at Saved, said once", () => {
    const f = formOf(rowOf(shell([{ kind: "picker", id: "cm", label: "Commenting", value: "now", saved: true, form: { action: "/t/prefs/cm" }, options: [{ value: "now", label: "Now" }] }]), "cm"));
    expect(f).toContain(`${line} data-dn-said="saved"></span></form>`);
  });
  it("a row that doesn't post has no form and no extra line", () => {
    const h = rowOf(shell([{ kind: "picker", id: "cm", label: "Commenting", value: "now", options: [{ value: "now", label: "Now" }] }]), "cm");
    expect(h).not.toContain("<form");
  });
});

describe("den-ui settings rows: a read-only text row", () => {
  it("draws no Save and no form, multi-line or not", () => {
    for (const multiline of [true, false]) {
      const h = rowOf(shell([{ kind: "text", id: "tok", label: "Token", value: "abc", readOnly: true, multiline }]), "tok");
      expect(h).not.toContain("<form");
      expect(h).not.toContain("<button");
    }
  });
});

describe("den-ui settings rows: a field's help is read with it", () => {
  const h = shell([
    { kind: "text", id: "pjn", label: "Name", help: "What people see.", value: "Web", maxLength: 40, form: { action: "/x" } },
    {
      kind: "form",
      id: "f",
      action: "/f",
      rows: [
        { kind: "text", id: "fq", label: "Quota", type: "number", help: "Per day.", value: "5" },
        { kind: "picker", style: "select", id: "fm", label: "Model", help: "Used for new chats.", value: "a", options: [{ value: "a", label: "A" }, { value: "b", label: "B" }] },
        { kind: "text", id: "fn", label: "Note", help: "Shown on the card.", multiline: true, maxLength: 200, value: "" },
      ],
    },
  ]);
  for (const [id, help] of [
    ["pjn", "What people see."],
    ["fq", "Per day."],
    ["fm", "Used for new chats."],
    ["fn", "Shown on the card."],
  ])
    it(`${id}: the control's aria-describedby names its help first, and the help has that id once`, () => {
      const ctl = new RegExp(`<(?:input|select|textarea)[^>]*\\bid="${id}-i"[^>]*>`).exec(h)?.[0] ?? "";
      expect(/aria-describedby="([^"]*)"/.exec(ctl)?.[1]?.split(" ")[0]).toBe(`${id}-h`);
      expect(h.split(`id="${id}-h"`).length - 1).toBe(1);
      expect(new RegExp(`id="${id}-h"[^>]*>${help.replace(".", "\\.")}<`).test(h)).toBe(true);
    });
});
