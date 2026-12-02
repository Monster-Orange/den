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
