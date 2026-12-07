import { describe, expect, it } from "@jest/globals";
import { settingsShellHtml } from "../../../packages/den-ui/src/settings-shell.js";
import { enText } from "../server/helpers/en-catalog.js";

const PROJECTS = ["North: billing", "alpha", "Customer platform", "zeta tools"].map((label, i) => ({ id: `p${i}`, label }));
const nav = (o: Record<string, unknown> = {}) => ({
  levels: [
    { id: "den", label: "This Den", sub: "this machine", panes: [{ id: "access", title: "Access", href: "/s?settings=access" }, { id: "watched", title: "Watched", href: "/s?settings=watched" }] },
    { id: "all", label: "All projects", sub: "defaults", panes: [{ id: "agents", title: "Agents defaults", href: "/s?settings=agents&all=1" }] },
  ],
  projects: {
    label: "Projects",
    items: PROJECTS,
    panes: [{ id: "general", title: "General" }, { id: "agents", title: "Agents" }],
    href: "/s?settings={pane}&project={project}",
    recent: ["p3", "p0"],
  },
  level: "project",
  project: "p0",
  ...o,
});
type Spec = Parameters<typeof settingsShellHtml>[0];
const spec = (o: Record<string, unknown> = {}): Spec => ({
  kind: "settings" as const,
  title: "Settings",
  base: "/",
  closeHref: "/",
  current: "agents",
  nav: nav(),
  panes: [
    { id: "general", title: "General", rows: [{ kind: "note", id: "n1", html: "<p>g</p>" }] },
    { id: "agents", title: "Agents", rows: [{ kind: "note", id: "n2", html: "<p>a</p>" }] },
  ],
  ...o,
}) as unknown as Spec;
const tree = (h: string) => h.slice(h.indexOf('<nav class="dn-tree"'), h.indexOf("</nav>", h.indexOf('<nav class="dn-tree"')) + 6);

describe("den-ui settings shell, option D (sidebar only): the nav contract", () => {
  it("puts nothing in the header: the title is the kit's title alone, with no level switcher", () => {
    const h = settingsShellHtml(spec());
    expect(h).toContain('<nav class="dn-tree"');
    expect(h).toMatch(/<h2[^>]*>Settings<\/h2>/);
    expect(h).not.toContain("dn-ctx");
    expect(h).not.toContain("data-context-pick");
  });

  it("draws one side list: the levels in order, then Projects", () => {
    const t = tree(settingsShellHtml(spec()));
    const heads = [...t.matchAll(/<div class="dn-lv[^"]*" data-lv="([^"]+)"/g)].map((m) => m[1]);
    expect(heads).toEqual(["den", "all", "projects"]);
    expect(t).toMatch(/This Den<\/span><span class="dn-tk">this machine<\/span>/);
  });

  it("lists projects A–Z by default, whatever order the product sends", () => {
    const t = tree(settingsShellHtml(spec()));
    const names = [...t.matchAll(/<div class="dn-pj(?: dn-open)?" data-pj="([^"]+)"/g)].map((m) => m[1]);
    expect(names).toEqual(["p1", "p2", "p0", "p3"]);
    expect(t).toMatch(/data-dn-recent="p3 p0"/);
    expect(t).toMatch(/<button type="button" aria-pressed="true" data-sort="az">/);
  });

  it("opens the current project in place and marks the current section, and only it", () => {
    const t = tree(settingsShellHtml(spec()));
    expect(t).toMatch(/<div class="dn-pj dn-open" data-pj="p0"/);
    expect([...t.matchAll(/aria-current="(?:page|true)"/g)]).toHaveLength(1);
    expect(t).toMatch(/<a class="dn-row" href="\/s\?settings=agents&amp;project=p0" data-pane="agents" aria-current="true">/);
  });

  it("links every other scope's sections to their own address, to switch in place", () => {
    const t = tree(settingsShellHtml(spec()));
    expect(t).toMatch(/<a class="dn-trow" href="\/s\?settings=access" data-dn-to="den">/);
    expect(t).toMatch(/<a class="dn-trow" href="\/s\?settings=general&amp;project=p1" data-dn-to="p1">/);
  });

  it("reads the pane's breadcrumb as {level or project} › {section}", () => {
    const h = settingsShellHtml(spec());
    expect(h).toMatch(/<span class="dn-crumb-s"[^>]*>North: billing<\/span><span class="dn-crumb-sep" aria-hidden="true">›<\/span><h3 class="dn-pane-title"[^>]*>Agents<\/h3>/);
    const den = settingsShellHtml(spec({ current: "access", nav: nav({ level: "den", project: undefined }), panes: [{ id: "access", title: "Access", rows: [] }] }));
    expect(den).toMatch(/<span class="dn-crumb-s"[^>]*>This Den<\/span>/);
  });

  it("takes Hub's words as data: Company in place of This Den", () => {
    const h = settingsShellHtml(spec({ nav: nav({ levels: [{ id: "co", label: "Company", panes: [{ id: "people", title: "People", href: "/c?settings=people" }] }] }) }));
    expect(tree(h)).toMatch(/Company<\/span>/);
    expect(h).not.toContain(enText("set.level.den"));
  });

  it("escapes what products send", () => {
    const h = settingsShellHtml(spec({ nav: nav({ projects: { ...nav().projects, items: [{ id: "x", label: "<b>x</b>", color: "red;background:url(x)" }] } }) }));
    expect(tree(h)).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(h).not.toContain("<b>x</b>");
    expect(h).not.toContain("url(x)");
  });
});
