import { describe, expect, it } from "@jest/globals";
import { settingsShellHtml } from "../../../packages/den-ui/src/settings-shell.js";

type Spec = Parameters<typeof settingsShellHtml>[0];
const page = (rows: unknown[]) =>
  settingsShellHtml({
    kind: "settings",
    title: "Settings",
    base: "/",
    closeHref: "/",
    panes: [{ id: "p", title: "P", rows: [{ kind: "form", id: "new", action: "/x", submit: "Create", cancel: {}, rows }] }],
  } as unknown as Spec);

const formOf = (h: string) => {
  const at = h.indexOf('<form class="dn-k dn-k-form"');
  return h.slice(at, h.indexOf("</form>", at));
};

describe("den-ui form rows: a free multipicker inside a form", () => {
  const h = page([{ kind: "multipicker", id: "cmds", name: "allowed", label: "Allowed commands", free: true, value: ["git status", "npm test"], groups: [] }]);

  it("draws the kit multipicker inside the form, as a row the kit wires", () => {
    const form = formOf(h);
    expect(form).toMatch(/<div class="dn-k dn-k-multipicker dn-k-f dn-k-f-mp" data-dn-row="multipicker" data-entry="cmds">/);
    expect(form).toMatch(/class="[^"]*\bdn-k-mp-add\b/);
  });

  it("posts one hidden input per chip, named by name ?? id", () => {
    const form = formOf(h);
    expect([...form.matchAll(/<input type="hidden" name="allowed" value="([^"]+)">/g)].map((m) => m[1])).toEqual(["git status", "npm test"]);
  });
});

describe("den-ui posting forms: fixed hidden values", () => {
  const h = page([]);
  const shell = (rows: unknown[]) =>
    settingsShellHtml({ kind: "settings", title: "Settings", base: "/", closeHref: "/", panes: [{ id: "p", title: "P", rows }] } as unknown as Spec);

  it("draws a form row's hidden values as hidden inputs, escaped", () => {
    const x = shell([{ kind: "form", id: "f", action: "/x", hidden: { op: "add", user: 'u"1' }, rows: [] }]);
    expect(formOf(x)).toContain('<input type="hidden" name="op" value="add">');
    expect(formOf(x)).toContain('<input type="hidden" name="user" value="u&quot;1">');
    expect(h).not.toContain('name="op"');
  });

  it("draws them on a button's own form, as on a list row's actions", () => {
    const x = shell([
      { kind: "action", id: "a", label: "Delivery", buttons: [{ label: "Turn off", form: { action: "/d", hidden: { repo: "mo/den", off: "1" } } }] },
      { kind: "list", id: "l", label: "Guests", rows: [{ title: "Ann", actions: [{ label: "Remove", form: { action: "/g", hidden: { op: "remove", user: "7" } } }] }] },
    ]);
    expect(x).toMatch(/<form [^>]*action="\/d"[^>]*>(?:<input [^>]*>)*<input type="hidden" name="repo" value="mo\/den"><input type="hidden" name="off" value="1">/);
    expect(x).toMatch(/<form [^>]*action="\/g"[^>]*>(?:<input [^>]*>)*<input type="hidden" name="op" value="remove"><input type="hidden" name="user" value="7">/);
  });
});
