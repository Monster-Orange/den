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
