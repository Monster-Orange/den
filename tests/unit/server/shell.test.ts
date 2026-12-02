import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { browserEntries } from "../helpers/browser-files.js";

const PUBLIC = path.join(process.cwd(), "src", "ui", "server", "public");
const read = (f: string) => fs.readFileSync(path.join(PUBLIC, f), "utf-8");
const SHELL = read("../../../page-frame/ui/shell.js");
const KIT = ["shell-html.js", "shell.css"]
  .map((f) =>
    fs.readFileSync(
      path.join(process.cwd(), "packages", "den-ui", "src", f),
      "utf-8",
    ),
  )
  .join("\n");

const PAGES: Record<string, { page: string; healthEnv?: string }> = {
  "local-dev.html": { page: "local-dev", healthEnv: "local" },
  "services.html": { page: "services" },
  "environments.html": { page: "environments" },
  "release.html": { page: "release", healthEnv: "local" },
  "logs.html": { page: "logs" },
  "settings.html": { page: "settings" },
  "index.html": { page: "tests" },
  "verify.html": { page: "verify" },
  "edge.html": { page: "edge" },
  "agents.html": { page: "agents" },
  "server-agent.html": { page: "server-agent" },
  "error.html": { page: "error" },
  "embed-connect.html": { page: "embed-connect" },
};

const NO_SHELL: Record<string, string> = {
  "embed.html": "the embedded agent pane (no cookie in the frame)",
};

describe("every page mounts the shell", () => {
  it.each(Object.keys(PAGES))("%s names its page in the title", (file) => {
    expect(read(file)).toMatch(/<title>__DEN_TITLE__ · [A-Z][\w ]+<\/title>/);
  });

  it("covers every page in public/: in PAGES or in NO_SHELL, not both", () => {
    const listed = [...Object.keys(PAGES), ...Object.keys(NO_SHELL)];
    expect(new Set(listed).size).toBe(listed.length);
    expect(
      browserEntries(PUBLIC)
        .filter((f) => f.endsWith(".html"))
        .sort(),
    ).toEqual(listed.sort());
  });

  it.each(Object.keys(NO_SHELL))("%s really mounts no shell", (file) => {
    expect(read(file)).not.toMatch(/id="den-shell"/);
  });

  it.each(Object.entries(PAGES))(
    "%s starts its body with the shell, then en.js and shell.js",
    (file, { page, healthEnv }) => {
      const html = read(file);
      const body = html.slice(html.indexOf("<body"));
      const first = body.slice(body.indexOf(">") + 1).trimStart();
      const pin = healthEnv ? ` data-health-env="${healthEnv}"` : "";
      expect(first).toMatch(
        new RegExp(
          `^<!--[^\\n]*-->\\s*<div id="den-shell" data-page="${page}"${pin}></div>\\s*<script src="/i18n/en.js"></script>\\s*<script src="/page-frame/ui/shell.js"></script>`,
        ),
      );
    },
  );

  it.each(Object.keys(PAGES))(
    "%s keeps no header, nav, env picker or header CSS of its own",
    (file) => {
      const html = read(file);
      expect(html).not.toMatch(/<header[\s>]/);
      expect(html).not.toMatch(/class="topbar"/);
      expect(
        (html.match(/<nav[\s>][^>]*/g) ?? []).map((n) =>
          n.replace(/\s+/g, " ").trim(),
        ),
      ).toEqual(
        file === "settings.html"
          ? [
              '<nav class="set-nav" id="set-nav" aria-label="Settings categories"',
            ]
          : [],
      );
      for (const id of [
        "env-sel",
        "version-pill",
        "health",
        "den-mark",
        "ws-pill",
      ])
        expect(html).not.toContain(`id="${id}"`);
      expect(html).not.toMatch(/^\s*(header|nav a|\.topbar)\s*\{/m);
      expect(html).not.toMatch(/envSel\.innerHTML = envs/);
    },
  );

  it("is served", async () => {
    const { domainUiFile } = await import("../../../src/page-kit/ui-assets.js");
    expect(
      domainUiFile(
        "/page-frame/ui/shell.js",
        path.resolve("src/ui/server/public"),
      ),
    ).toBe(path.resolve("src/page-frame/ui/shell.js"));
  });
});

describe("the shell's source", () => {
  it("draws the title in the theme's display face", () => {
    expect(KIT).toMatch(/\.den-title \{\s*font: 600 15px var\(--display\);/);
  });
  it("uses no color literal (theme tokens only, R2)", () => {
    const scrim = /rgb\(0 0 0 \/ 0?\.\d+\)/g;
    expect(SHELL.replace(scrim, "")).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
    expect(SHELL.replace(scrim, "")).not.toMatch(/rgb\(0 0 0/);
  });
  it("draws the scope as the prototype's .ib menus, one Workspace control (R4)", () => {
    expect(SHELL).toMatch(
      /DUI\.scopeHtml\(\{[\s\S]*?orgCrumb\([\s\S]*?id: "ws-pill",\s*key: "ws",[\s\S]*?menu: true,[\s\S]*?id: "env-btn",\s*key: "env",[\s\S]*?menu: true,/,
    );
    expect(SHELL.match(/id: "ws-pill"/g)).toHaveLength(1);
    expect(SHELL).toMatch(/function orgCrumb\([\s\S]*?id: "org-crumb",/);
    expect(SHELL).not.toMatch(/scope-sel|scope-wrap|den-ws-pill/);
    const header = read("../../../page-frame/ui/header.js");
    expect(header).not.toMatch(
      /ws-menu|_renderPickerPill|key\.textContent = "Focus"/,
    );
    expect(read("workspace-picker.js")).not.toMatch(
      /buildWorkspacePillModel|buildWorkspaceMenuModel/,
    );
  });
  it("lists pages only in its NAV registry (R11a)", () => {
    const all = [...SHELL.matchAll(/href: "(\/[^"]*)"/g)].map((m) => m[1]);
    const hrefs = all.filter((h) => !h.includes("#") && !h.includes("?"));
    for (const h of all.filter((x) => x.includes("#") || x.includes("?")))
      expect([h, hrefs.includes(h.split(/[#?]/)[0])]).toEqual([h, true]);
    expect(all.filter((h) => h.includes("#")).sort()).toEqual([
      "/settings#access",
      "/settings#agents.hub",
    ]);
    expect(all.filter((h) => h.includes("?"))).toEqual([]);
    expect(hrefs.sort()).toEqual(
      [
        "/agents",
        "/terminals",
        "/edge",
        "/environments",
        "/graph",
        "/local-dev",
        "/logs",
        "/settings",
        "/release",
        "/services",
        "/test-runs",
        "/verify",
      ].sort(),
    );
    expect(SHELL).not.toMatch(
      /href="\/(local-dev|services|logs|tests|environments|release)"/,
    );
    for (const f of Object.keys(PAGES))
      expect(read(f)).not.toMatch(/class="den-(ni|rail-link)"/);
  });
});

describe("one main landmark per page (SA's dev.17 run)", () => {
  it.each(Object.keys(PAGES))(
    '%s wraps its content in <main id="den-content">, its only main',
    (file) => {
      const html = read(file);
      expect(html.match(/<main[\s>][^>]*>/g)).toEqual([
        '<main id="den-content">',
      ]);
      expect(html).not.toMatch(/role="main"/);
      expect(html).toMatch(
        /<script src="\/page-frame\/ui\/shell\.js"><\/script>\s*(<!--[^\n]*-->\s*)?<main id="den-content">/,
      );
      expect(html).toMatch(/<\/main>\s*<\/body>/);
    },
  );
  it("the skip link goes to it", () => {
    expect(KIT).toContain('href="#den-content"');
    expect(SHELL).toMatch(/getElementById\("den-content"\)/);
  });
});

describe("frame leftovers are gone", () => {
  it("Logs' layout toggle is in its toolbar, not a band of its own", () => {
    const html = read("logs.html");
    expect(html).not.toContain('class="subbar"');
    const bar = html.slice(
      html.indexOf('<div class="logs-toolbar" id="logs-toolbar">'),
      html.indexOf('<div class="logs-area'),
    );
    expect(bar).toContain('id="log-dir-seg"');
  });
});

describe("header.js drives one env for every page", () => {
  const header = read("../../../page-frame/ui/header.js");
  it("fills the shell's picker and restores the last env", () => {
    expect(header).toMatch(/export function envReady\(\)/);
    expect(header).toMatch(/localStorage\.setItem\(LS_ENV, sel\.value\)/);
  });
  it("switching the env view is a browser preference: no request at all", () => {
    const body = header.slice(
      header.indexOf("export function envReady()"),
      header.indexOf("export function currentEnv()"),
    );
    const onChange = body.slice(body.indexOf('sel.addEventListener("change"'));
    expect(onChange).not.toMatch(/fetch\(/);
    expect(onChange).toMatch(/localStorage\.setItem/);
  });
  it.each(["index.html", "services.html", "logs.html"])(
    "%s waits for it instead of filling its own",
    (f) => {
      expect(read(f)).toMatch(/await envReady\(\);/);
    },
  );
  it("Local Dev and Releases check local health, whatever the picker says", () => {
    expect(header).toMatch(/dataset\?\.healthEnv \|\| currentEnv\(\)/);
    expect(read("local-dev.html")).not.toMatch(/getElementById\("env-sel/);
  });
});

describe("Environments groups services by their repo's org", () => {
  const env = read("environments.html");
  it("reads each repo's org from /api/orgs?repos=1, not from health rows", () => {
    expect(env).toContain('fetch("/api/orgs?repos=1")');
    expect(env).toMatch(/org: orgOfRepo\[r\.repo\] \|\| ""/);
    expect(env).not.toMatch(/org: r\.org/);
  });
  it("loads the shell's behaviour like every other page", () => {
    expect(env).toMatch(/from "\/page-frame\/ui\/header\.js"/);
  });
});

describe("the old settings entry points go to the Settings page (R21)", () => {
  const local = read("local-dev.html");
  it("Workspaces' ⋯ menu links to the workspace's settings; the list's ⚙ footer is gone (R24b/c)", () => {
    expect(local).not.toContain("sidebar-settings-btn");
    expect(local).toMatch(
      /<a role="menuitem" href="\/settings\?project=\$\{enc\}#workspace">\$\{escHtml\(pT\("pj\.setup", "Project setup"\)\)\}<\/a>/,
    );
    expect(local).toContain("const enc = encodeURIComponent(wsName);");
    expect(local.match(/location\.href = "\/settings#editor"/g)).toHaveLength(
      2,
    );
  });
  it("the old panel is gone, not left as a second UI", () => {
    for (const gone of [
      "showSettingsPanel",
      "renderSettingsCategory",
      "loadWsEditorSettings",
      "settings-nav",
      "data-settings-cat",
      "ctab-ws-settings",
      "lang-override",
      "postSettings",
    ])
      expect([gone, local.includes(gone)]).toEqual([gone, false]);
  });
  it("the rail's Settings item and the user menu's All settings", () => {
    expect(SHELL).toMatch(/href: "\/settings",/);
    expect(SHELL).toMatch(/settings: \{\s*href: SETTINGS\.href,/);
    expect(KIT).toMatch(/settingsHtml\(settings, lang\)/);
    expect(read("appearance.js")).toContain(
      '{ label: t("um.all"), href: "/settings#appearance" }',
    );
  });
  it("Den's rows live only in the registry (settings-registry.js)", () => {
    const page = read("settings-page.js");
    expect(page).toMatch(/shell\.settings\(\)/);
    expect(page).not.toMatch(/registerSetting\(/);
    for (const f of browserEntries(PUBLIC))
      if (
        ![
          "../../../settings/ui/settings-registry.js",
          "../../../page-frame/ui/shell.js",
        ].includes(f) &&
        fs.statSync(path.join(PUBLIC, f)).isFile()
      )
        expect([f, /registerSetting\(/.test(read(f))]).toEqual([f, false]);
  });
});
