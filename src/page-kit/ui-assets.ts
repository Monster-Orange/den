import * as fs from "fs";
import * as http from "http";
import * as path from "path";
import { getEngineRoot } from "../shared/paths.js";
import { serveFile, stampServed } from "../ui/server/http-helpers.js";

export const UI_MODULES: readonly string[] = [
  "/graph.js",
  "/graph-model.js",
  "/graph.css",
  "/appearance.js",
  "/health-fit.js",
  "/health-rollup.js",
  "/settings-page.js",
  "/settings-save-opts.js",
  "/bell.js",
  "/bell-row-acts.js",
  "/alerts.js",
  "/alert-sounds.js",
  "/den-sw.js",
  "/edge-page.js",
  "/address-card.js",
  "/agents-section.js",
  "/agents-page.js",
  "/agents-core.js",
  "/agents-url.js",
  "/agents-rows.js",
  "/agents-list.js",
  "/agents-data.js",
  "/agents-layout.js",
  "/agents-phone.js",
  "/agent-read.js",
  "/agent-card.js",
  "/safe-markdown.js",
  "/agents-bar.js",
  "/agents-term.js",
  "/agents-panes.js",
  "/agents-pins.js",
  "/agents-order-actions.js",
  "/agents-full-window.js",
  "/agents-drag.js",
  "/agents-skills.js",
  "/agents-skills.css",
  "/agents-remove-all.js",
  "/agents-actions.js",
  "/agents-start-dialog.js",
  "/agent-helpers.js",
  "/agent-order.js",
  "/agent-bands.js",
  "/agent-this-den.js",
  "/agent-groups.js",
  "/agent-hub-work.js",
  "/agents-row-messages.js",
  "/agents-keep.js",
  "/agent-loss.js",
  "/poc-card.js",
  "/workspace-picker.js",
  "/project-colour-picker.js",
  "/transcript-view.js",
  "/agent-start.js",
  "/persona-ui.js",
  "/persona-pane.js",
  "/persona-copy-all.js",
  "/persona-form.js",
  "/persona-model.js",
  "/persona-ui.css",
  "/term-input.js",
  "/term-touch.js",
  "/phone-bar.js",
  "/phone-screen.js",
  "/term-drop.js",
  "/agent-composer.js",
  "/i18n/ja.js",
  "/i18n/es.js",
  "/i18n/en.js",
  "/view-scope.js",
  "/server-agent-page.js",
  "/svc-panel.js",
  "/log-source.js",
  "/pane-keys.js",
  "/pane-reconnect.js",
  "/term-pane.js",
  "/peek.js",
  "/bell-links.js",
  "/bell-coach.js",
  "/bell-message.js",
  "/bell-words.js",
  "/card-lines.js",
  "/peek.css",
  "/shell-pick.js",
  "/terminals-list.js",
  "/pty-refusal.js",
  "/ws-delete-agents.js",
  "/project-delete.js",
  "/project-delete-stacks.js",
  "/project-delete-step.js",
  "/project-empty.js",
  "/project-legacy.js",
  "/add-service.js",
  "/local-dev-actions.js",
];

export const VENDOR_ASSETS: Readonly<Record<string, string>> = {
  "/vendor/elk.bundled.js": "elkjs/lib/elk.bundled.js",
  "/vendor/xterm.mjs": "@xterm/xterm/lib/xterm.mjs",
  "/vendor/xterm.css": "@xterm/xterm/css/xterm.css",
  "/vendor/addon-fit.mjs": "@xterm/addon-fit/lib/addon-fit.mjs",
  "/vendor/addon-web-links.mjs":
    "@xterm/addon-web-links/lib/addon-web-links.mjs",
  "/vendor/html-to-image.js": "html-to-image/dist/html-to-image.js",
};

export function vendorAssetFile(
  pathname: string,
  engineRoot: string = getEngineRoot(),
): string | null {
  const rel = Object.hasOwn(VENDOR_ASSETS, pathname)
    ? VENDOR_ASSETS[pathname]
    : undefined;
  if (!rel) return null;
  let dir = path.resolve(engineRoot);
  for (;;) {
    const candidate = path.join(dir, "node_modules", rel);
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export const KIT_FILES: readonly string[] = [
  "fonts.css",
  "tokens.css",
  "base.css",
  "themes/sketch.css",
  "busy.js",
  "busy-words.js",
  "busy.css",
  "action.js",
  "toast.js",
  "toast.css",
  "dialog.js",
  "dialog.css",
  "savestate.js",
  "savestate.css",
  "panel-fold.js",
  "panel-fold.css",
  "popover.js",
  "popover.css",
  "switch.js",
  "switch.css",
  "filter-bar.js",
  "filter-bar.css",
  "bulk-bar.js",
  "bulk-bar.css",
  "button.js",
  "button.css",
  "setting-row.js",
  "setting-row.css",
  "setting-field.js",
  "setting-field.css",
  "group-header.js",
  "group-header.css",
  "full-window.js",
  "sortable.js",
  "sortable.css",
  "time.js",
  "attention.js",
  "preview.js",
  "preview-frame.js",
  "update-pill.js",
  "update-pill.css",
  "suggestions-menu.js",
  "suggestions-menu.css",
  "pager.js",
  "pager.css",
  "tabs.js",
  "tabs.css",
  "dialog-nav.js",
  "dialog-nav.css",
  "dialog-nav-contexts.css",
  "settings-shell.js",
  "settings-shell.css",
  "list-row.js",
  "list-row.css",
  "code-input.js",
  "code-input.css",
  "strings-en.js",
  "strings-es.js",
  "strings-ja.js",
  "strings.js",
  "icons.js",
  "shell-html.js",
  "shell-client.js",
  "shell.css",
  "version.js",
  "whatsnew.js",
  "whatsnew.css",
  "report.js",
  "report.css",
  "report-shot.js",
  "kit.js",
  "popups.html",
  "popups.js",
  "fonts/rubik-latin-400-normal.woff2",
  "fonts/rubik-latin-ext-400-normal.woff2",
  "fonts/rubik-latin-500-normal.woff2",
  "fonts/rubik-latin-ext-500-normal.woff2",
  "fonts/space-mono-latin-400-normal.woff2",
  "fonts/space-mono-latin-ext-400-normal.woff2",
  "marks/den.svg",
  "marks/den-16.svg",
];

export function kitAssetFile(
  pathname: string,
  engineRoot: string = getEngineRoot(),
): string | null {
  if (!pathname.startsWith("/kit/")) return null;
  const rel = pathname.slice("/kit/".length);
  if (!KIT_FILES.includes(rel)) return null;
  const file = path.join(engineRoot, "packages", "den-ui", "src", rel);
  return fs.existsSync(file) ? file : null;
}

export const KIT_SHELL_SCRIPT = "/den-ui-shell.js";
const KIT_SHELL_PARTS = [
  "strings-en.js",
  "strings-es.js",
  "strings-ja.js",
  "strings.js",
  "icons.js",
  "shell-html.js",
  "shell-client.js",
];
const KIT_SHELL_SCOPED: ReadonlyArray<{ file: string; names: string[] }> = [
  { file: "dialog.js", names: ["openerOf", "focusBack"] },
];
const KIT_SHELL_NAMES = [
  "shellHtml",
  "topBarHtml",
  "markHtml",
  "withOrgMenu",
  "railHtml",
  "railGroupHtml",
  "navItemHtml",
  "versionChipHtml",
  "reportButtonHtml",
  "hydrateShell",
  "syncPinToggles",
  "setCrumbTag",
  "icon",
  "esc",
  "kitT",
  "addStrings",
  "setProduct",
  "scopeHtml",
  "scopeCrumbHtml",
  "searchHtml",
  "bellButtonHtml",
  "bellPanelHtml",
  "bellCount",
  "accountHtml",
  "accountMenuHtml",
  "sameAsLogin",
  "menuHasFilter",
  "menuFilterParts",
  "settingsHtml",
  "appearanceButtonHtml",
  "appearanceMenuHtml",
  "waitingHtml",
  "hydrateScope",
  "hydrateSearch",
  "hydrateBell",
  "hydrateAccount",
  "attachMenuFilter",
  "hydrateAppearance",
  "setWaiting",
];

export function stripBlockComments(src: string): string {
  const lines = src.split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*\/\*/.test(lines[i]!)) {
      let j = i;
      let close = lines[j]!.indexOf("*/", lines[j]!.indexOf("/*") + 2);
      while (close < 0 && j + 1 < lines.length) {
        j++;
        close = lines[j]!.indexOf("*/");
      }
      if (close >= 0 && lines[j]!.slice(close + 2).trim() === "") {
        i = j;
        continue;
      }
    }
    out.push(lines[i]!);
  }
  return out.join("\n");
}

export const KIT_SHELL_EXPORTS: readonly string[] = KIT_SHELL_NAMES;

export function kitShellScript(
  engineRoot: string = getEngineRoot(),
): string | null {
  const dir = path.join(engineRoot, "packages", "den-ui", "src");
  const parts: string[] = [];
  for (const { file: f, names } of KIT_SHELL_SCOPED) {
    const file = path.join(dir, f);
    if (!fs.existsSync(file)) return null;
    parts.push(
      `// ── den-ui ${f} (its own scope) ──\n` +
        `const { ${names.join(", ")} } = (function () {\n` +
        stripBlockComments(fs.readFileSync(file, "utf-8"))
          .replace(/^import\s+[^;]+;\s*$/gm, "")
          .replace(/\bimport\("\.\/([\w-]+\.js)"\)/g, 'import("/kit/$1")')
          .replace(/^export\s+(?=(async\s+)?function|const|let|class)/gm, "") +
        `\nreturn { ${names.join(", ")} };\n})();`,
    );
  }
  for (const f of KIT_SHELL_PARTS) {
    const file = path.join(dir, f);
    if (!fs.existsSync(file)) return null;
    parts.push(
      `// ── den-ui ${f} ──\n` +
        fs
          .readFileSync(file, "utf-8")
          .replace(/^(import|export)\s*\{[^}]*\}\s*from\s*"[^"]+";\s*$/gm, "")
          .replace(/^import\s+[^;]+;\s*$/gm, "")
          .replace(/^export\s+(?=(async\s+)?function|const|let|class)/gm, ""),
    );
  }
  return (
    "(function () {\n" +
    parts.join("\n") +
    `\nwindow.DenUIShell = { ${KIT_SHELL_NAMES.join(", ")} };\n})();\n`
  );
}

export const KIT_PAGE_CSS: readonly string[] = [
  "/kit/button.css",
  "/kit/shell.css",
  "/kit/whatsnew.css",
  "/kit/report.css",
  "/kit/busy.css",
  "/kit/toast.css",
  "/kit/dialog.css",
  "/kit/group-header.css",
  "/kit/sortable.css",
];

export function kitPage(html: string): string {
  const shell = '<script src="/page-frame/ui/shell.js"></script>';
  if (!html.includes(shell)) return html;
  const links =
    KIT_PAGE_CSS.map((href) => `<link rel="stylesheet" href="${href}" />`).join(
      "",
    ) +
    '<script src="/page-frame/ui/page-token.js"></script>' +
    '<script src="/page-frame/ui/toast-place.js"></script>';
  return html
    .replace("</head>", () => `${links}</head>`)
    .replace(
      shell,
      () => `<script src="${KIT_SHELL_SCRIPT}"></script>${shell}`,
    );
}

export function uiModuleFile(
  pathname: string,
  publicDir: string,
): string | null {
  if (pathname === "/health-rollup.js")
    return path.join(publicDir, "../../../shared/health/rollup-rule.js");
  return UI_MODULES.includes(pathname)
    ? path.join(publicDir, pathname.slice(1))
    : null;
}

const DOMAIN_UI = /^\/([a-z][a-z0-9-]*)\/ui\/([a-z0-9][a-z0-9._-]*)$/;
const DOMAIN_UI_TYPES = new Set([".js", ".css", ".html"]);

export function domainUiFile(
  pathname: string,
  publicDir: string,
): string | null {
  const m = DOMAIN_UI.exec(pathname);
  if (!m || !DOMAIN_UI_TYPES.has(path.extname(m[2]))) return null;
  const file = path.join(publicDir, "..", "..", "..", m[1], "ui", m[2]);
  try {
    return fs.lstatSync(file).isFile() ? file : null;
  } catch {
    return null;
  }
}

const ISLAND = /^\/islands\/([A-Za-z0-9][A-Za-z0-9-]*\.js)$/;

export function islandFile(pathname: string, publicDir: string): string | null {
  const m = ISLAND.exec(pathname);
  if (!m) return null;
  const file = path.join(publicDir, "islands", m[1]);
  try {
    return fs.lstatSync(file).isFile() ? file : null;
  } catch {
    return null;
  }
}

export function serveUiAsset(
  res: http.ServerResponse,
  pathname: string,
  publicDir: string,
): boolean {
  const ui =
    uiModuleFile(pathname, publicDir) ??
    domainUiFile(pathname, publicDir) ??
    islandFile(pathname, publicDir);
  if (ui) {
    serveFile(res, ui);
    return true;
  }
  if (pathname === KIT_SHELL_SCRIPT) {
    const js = kitShellScript();
    if (!js) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
      return true;
    }
    res.writeHead(200, {
      "Content-Type": "text/javascript; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(stampServed("den-ui-shell.js", js));
    return true;
  }
  if (pathname.startsWith("/kit/")) {
    const kit = kitAssetFile(pathname);
    if (!kit) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
      return true;
    }
    const bytes = kit.endsWith(".woff2") || kit.endsWith(".svg");
    res.writeHead(200, {
      "Content-Type": kit.endsWith(".css")
        ? "text/css; charset=utf-8"
        : kit.endsWith(".js")
          ? "text/javascript; charset=utf-8"
          : kit.endsWith(".svg")
            ? "image/svg+xml"
            : kit.endsWith(".html")
              ? "text/html; charset=utf-8"
              : "font/woff2",
      "Cache-Control": bytes ? "public, max-age=86400" : "no-cache",
    });
    res.end(
      bytes
        ? fs.readFileSync(kit)
        : stampServed(kit, fs.readFileSync(kit, "utf-8")),
    );
    return true;
  }
  if (!pathname.startsWith("/vendor/")) return false;
  const file = vendorAssetFile(pathname);
  if (!file) {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found");
    return true;
  }
  res.writeHead(200, {
    "Content-Type": file.endsWith(".css")
      ? "text/css"
      : "application/javascript",
    "Cache-Control": "public, max-age=86400",
  });
  res.end(fs.readFileSync(file));
  return true;
}

export function kitSiteDir(engineRoot: string = getEngineRoot()): string {
  return path.join(engineRoot, "packages", "den-ui", "src", "site");
}

export const SITE_FILES: readonly string[] = [
  "/favicon.ico",
  "/favicon.svg",
  "/apple-touch-icon.png",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable-512.png",
  "/site.webmanifest",
];

let headSnippet: string | null = null;
export function kitHeadSnippet(): string {
  if (headSnippet === null) {
    try {
      headSnippet = fs
        .readFileSync(path.join(kitSiteDir(), "head.html"), "utf-8")
        .trim();
    } catch {
      headSnippet = "";
    }
  }
  return headSnippet;
}

const SITE_HEAD_SLOT = "<!--den-site-head-->";

export function sitePage(html: string): string {
  const snip = kitHeadSnippet();
  if (!snip || html.includes(snip)) return html;
  if (html.includes(SITE_HEAD_SLOT))
    return html.replace(SITE_HEAD_SLOT, () => snip);
  const head = /<head(\s[^>]*)?>/i.exec(html);
  if (!head) return html;
  const at = head.index + head[0].length;
  return html.slice(0, at) + snip + html.slice(at);
}

const SITE_TYPES: Record<string, string> = {
  ".ico": "image/x-icon",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
};

export function serveSiteFile(
  res: http.ServerResponse,
  pathname: string,
  productTitle: string,
): boolean {
  if (!SITE_FILES.includes(pathname)) return false;
  const file = path.join(kitSiteDir(), pathname.slice(1));
  let bytes: Buffer;
  try {
    bytes = fs.readFileSync(file);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found");
    return true;
  }
  if (pathname === "/site.webmanifest") {
    const m = JSON.parse(bytes.toString("utf-8")) as Record<string, unknown>;
    res.writeHead(200, {
      "Content-Type": SITE_TYPES[".webmanifest"],
      "Cache-Control": "no-store",
    });
    res.end(
      JSON.stringify({
        ...m,
        name: productTitle,
        short_name: productTitle,
        start_url: "/agents",
        scope: "/",
      }),
    );
    return true;
  }
  res.writeHead(200, {
    "Content-Type":
      SITE_TYPES[path.extname(file)] ?? "application/octet-stream",
    "Cache-Control": "public, max-age=86400",
  });
  res.end(bytes);
  return true;
}
