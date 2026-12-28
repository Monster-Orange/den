import { describe, expect, it } from "@jest/globals";
import {
  settingsShellHtml,
  type ShellRow,
} from "../../../packages/den-ui/src/settings-shell.js";

type Spec = Parameters<typeof settingsShellHtml>[0];
const shell = (rows: unknown[]) =>
  settingsShellHtml({
    kind: "settings",
    title: "Settings",
    base: "/",
    closeHref: "/",
    panes: [{ id: "p", title: "P", rows }],
  } as unknown as Spec);
const row = (id: string, more: Record<string, unknown> = {}) => ({
  kind: "action",
  id,
  label: id.toUpperCase(),
  buttons: [],
  ...more,
});
const ids = (h: string) =>
  [...h.matchAll(/data-dn-row="[^"]*" data-entry="([^"]*)"/g)].map((m) => m[1]);
const button = (h: string) =>
  /<button type="button" class="[^"]*\bdn-k-morebtn\b[^"]*"([^>]*)>/.exec(
    h,
  )?.[1];
const box = (h: string) => h.slice(h.indexOf('class="dn-k-morebox"'));

describe("den-ui settings shell: More", () => {
  it("puts the rows marked more behind one closed button that counts them", () => {
    const h = shell([
      row("a"),
      row("b", { more: true }),
      row("c"),
      row("d", { more: true }),
    ]);
    expect(ids(h)).toEqual(["a", "c", "b", "d"]);
    expect(button(h)).toContain('aria-expanded="false"');
    expect(button(h)).toContain('data-dn-count="2"');
    const controls = /aria-controls="([^"]*)"/.exec(button(h) ?? "")?.[1];
    expect(box(h)).toMatch(
      new RegExp(`^class="dn-k-morebox" id="${controls}" hidden>`),
    );
    expect(ids(box(h))).toEqual(["b", "d"]);
  });

  it("draws no button in a pane with nothing under More", () => {
    const h = shell([row("a"), row("b")]);
    expect(button(h)).toBeUndefined();
    expect(h).not.toContain("dn-k-morebox");
  });

  it("opens More when a row under it has something to say", () => {
    const h = shell([
      row("a"),
      row("b", { more: true, failed: true, status: "x" }),
    ]);
    expect(button(h)).toContain('aria-expanded="true"');
    expect(box(h)).toMatch(/^class="dn-k-morebox" id="[^"]*">/);
  });

  it("opens More when a row under it needs the person", () => {
    const h = shell([row("a"), row("b", { more: true, alert: true })]);
    expect(button(h)).toContain('aria-expanded="true"');
    expect(box(h)).toMatch(/^class="dn-k-morebox" id="[^"]*">/);
  });

  it("puts rows that share a fold behind their own button, where the first one was", () => {
    const h = shell([
      row("a"),
      row("s1", { fold: "Pick (2)" }),
      row("s2", { fold: "Pick (2)" }),
      row("b"),
      row("c", { more: true }),
    ]);
    expect(ids(h)).toEqual(["a", "s1", "s2", "b", "c"]);
    const buttons = [
      ...h.matchAll(
        /<button type="button" class="[^"]*\bdn-k-morebtn\b[^"]*"([^>]*)>([^<]*)</g,
      ),
    ];
    expect(buttons.map((b) => b[2])).toEqual(["Pick (2)", "More (1)"]);
    const controls = buttons.map(
      (b) => /aria-controls="([^"]*)"/.exec(b[1]!)?.[1],
    );
    expect(new Set(controls).size).toBe(2);
    for (const b of buttons) expect(b[1]).toContain('aria-expanded="false"');
  });

  it("shows a heading once when a fold sits inside its group", () => {
    const h = shell([
      row("a", { heading: "H1" }),
      row("s1", { heading: "H1", fold: "Pick (1)" }),
      row("b", { heading: "H1" }),
      row("s2", { heading: "H2", fold: "Other (1)" }),
      row("c", { heading: "H2" }),
    ]);
    const heads = [...h.matchAll(/<h4[^>]*>([^<]*)<\/h4>/g)].map((m) => m[1]);
    expect(heads).toEqual(["H1", "H2"]);
    expect(h.indexOf(">H2<")).toBeLessThan(h.indexOf(">Other (1)<"));
  });

  it("tells search which entries sit under More", () => {
    const h = shell([row("a"), row("b", { more: true })]);
    const entries = JSON.parse(
      (/data-dn-entries="([^"]*)"/.exec(h)?.[1] ?? "[]").replace(
        /&quot;/g,
        '"',
      ),
    );
    expect(entries).toEqual([
      { id: "a", label: "A" },
      { id: "b", label: "B", more: true },
    ]);
  });

  it("tells search that a row behind a fold sits under More", () => {
    const h = shell([row("a"), row("s1", { fold: "Pick (1)" })]);
    const entries = JSON.parse(
      (/data-dn-entries="([^"]*)"/.exec(h)?.[1] ?? "[]").replace(
        /&quot;/g,
        '"',
      ),
    );
    expect(entries).toEqual([
      { id: "a", label: "A" },
      { id: "s1", label: "S1", more: true },
    ]);
  });

  it("heads each run of rows that share a heading", () => {
    const h = shell([
      row("a", { heading: "One" }),
      row("b", { heading: "One" }),
      row("c", { heading: "Two" }),
    ]);
    const heads = [...h.matchAll(/<h4 class="dn-k-gh">/g)];
    expect(heads).toHaveLength(2);
    expect(h.indexOf('class="dn-k-gh"')).toBeLessThan(
      h.indexOf('data-entry="a"'),
    );
    expect(h.lastIndexOf('class="dn-k-gh"')).toBeGreaterThan(
      h.indexOf('data-entry="b"'),
    );
  });

  it("keeps a list row with a see-all link shown and draws its link", () => {
    const list: ShellRow = {
      kind: "list",
      id: "l",
      label: "L",
      rows: [{ title: "One" }],
      more: { label: "See all", href: "/all" },
    };
    const h = shell([row("a"), list]);
    expect(ids(h)).toEqual(["a", "l"]);
    expect(button(h)).toBeUndefined();
    expect(h).not.toContain("dn-k-morebox");
    expect(h).toContain('<a class="dn-k-more" href="/all">See all</a>');
    const entries = JSON.parse(
      (/data-dn-entries="([^"]*)"/.exec(h)?.[1] ?? "[]").replace(
        /&quot;/g,
        '"',
      ),
    );
    expect(entries).toEqual([
      { id: "a", label: "A" },
      { id: "l", label: "L" },
    ]);
  });

  it("still folds a row marked more next to a list row with a see-all link", () => {
    const list: ShellRow = {
      kind: "list",
      id: "l",
      label: "L",
      rows: [{ title: "One" }],
      more: { label: "See all", href: "/all" },
    };
    const folded: ShellRow = {
      kind: "action",
      id: "b",
      label: "B",
      buttons: [],
      more: true,
    };
    const h = shell([list, folded]);
    expect(ids(h)).toEqual(["l", "b"]);
    expect(button(h)).toContain('data-dn-count="1"');
    expect(ids(box(h))).toEqual(["b"]);
  });
});
