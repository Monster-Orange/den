import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { browserEntries } from "../helpers/browser-files.js";
import { sourceFiles } from "../helpers/source-dirs.js";

const ROOT = process.cwd();
const PUBLIC = path.join(ROOT, "src", "ui", "server", "public");
const INJECT = path.join(ROOT, "src", "reports", "ui", "report-inject.js");

const CONSTRUCT =
  /<dialog\b|createElement\(\s*["']dialog["']\s*\)|role=\\?["'](?:alert)?dialog\\?["']|setAttribute\(\s*["']role["']\s*,\s*["'](?:alert)?dialog["']|\bden-drawer(?![\w-])|showPopover\(|\bpopover=|\.popover\s*=/;

const LAYER =
  /<dialog\b|createElement\(\s*["']dialog["']\s*\)|role=\\?["'](?:alert)?dialog\\?["']|setAttribute\(\s*["']role["']\s*,\s*["'](?:alert)?dialog["']|\bden-drawer(?![\w-])/;

const NOT_POPUPS: Record<string, string> = {
  "src/reports/ui/report-inject.js": "the injector's own selectors",
  "src/page-kit/ui/popover.js": "how pop-ups close: a selector list",
};

const OWN: {
  file: string;
  anchor: string;
  mark: RegExp | null;
  why: string;
}[] = [
  {
    file: "packages/den-ui/src/report.js",
    anchor: "fb-dlg",
    mark: null,
    why: "the Report form itself",
  },
  {
    file: "packages/den-ui/src/busy.js",
    anchor: "bz-dlg",
    mark: /btn\("report"\)/,
    why: "the working card: Report behind its Details",
  },
  {
    file: "packages/den-ui/src/toast.js",
    anchor: "stack.showPopover",
    mark: null,
    why: "the notice stack in the top layer; it is not a pop-up and builds none",
  },
  {
    file: "src/page-frame/ui/toast-place.js",
    anchor: "el.showPopover",
    mark: null,
    why: "puts a short message in the top layer over an open window; it is not a pop-up and builds none",
  },
  {
    file: "packages/den-ui/src/suggestions-menu.js",
    anchor: "p.el.",
    mark: null,
    why: "a list beside a text box that holds the focus in the box; it is not a pop-up and has no controls for Report",
  },
  {
    file: "src/ui/server/public/bell.js",
    anchor: "den-bell-ask",
    mark: null,
    why: "an ask drawn inside the bell's panel, whose foot has Report",
  },
  {
    file: "packages/den-ui/src/shell-client.js",
    anchor: "railBox",
    mark: /den-rb-drawer/,
    why: "the rail as a drawer on a phone: its scrim covers the top bar, so the kit draws Report in it",
  },
  {
    file: "src/page-frame/ui/shell.js",
    anchor: "topShow",
    mark: null,
    why: "puts a pop-up built elsewhere in the top layer; builds none",
  },
  {
    file: "src/page-frame/ui/shell.js",
    anchor: "data-den-top-added",
    mark: null,
    why: "puts a pop-up built elsewhere in the top layer; builds none",
  },
  {
    file: "packages/den-ui/src/popover.js",
    anchor: "showPopover",
    mark: /setAttribute\("role", "dialog"\)/,
    why: "puts the kit popover, a role=dialog the injector sees, in the top layer over a modal",
  },
  {
    file: "packages/den-ui/src/markdown-editor.js",
    anchor: "box.showPopover",
    mark: /setAttribute\("role", "dialog"\)/,
    why: "puts the editor's full screen, a role=dialog the injector sees, in the top layer",
  },
  {
    file: "src/page-frame/ui/topbar.js",
    anchor: "pop.showPopover",
    mark: /createElement\("dialog"\)/,
    why: "shows the admin password ask, a dialog the injector sees",
  },
];

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

function skipped(): string[] {
  const src = fs.readFileSync(INJECT, "utf-8");
  const block = /export const SKIP = \[([\s\S]*?)\]/.exec(src)?.[1] ?? "";
  return [...block.matchAll(/["']\.([\w-]+)["']/g)].map((m) => m[1]);
}

interface Site {
  file: string;
  line: number;
  text: string;
  near: string;
}

function sites(): Site[] {
  const files = [
    ...sourceFiles(path.join(ROOT, "src", "ui"), {
      match: /\.(js|ts|html)$/,
      deep: true,
      domains: true,
      root: ROOT,
    }),
    ...walk(path.join(ROOT, "packages", "den-ui", "src")),
  ].filter((f) => /\.(js|ts|html)$/.test(f) && !f.endsWith(".d.ts"));
  const out: Site[] = [];
  for (const abs of files) {
    const file = path.relative(ROOT, abs);
    if (NOT_POPUPS[file]) continue;
    const lines = fs.readFileSync(abs, "utf-8").split("\n");
    lines.forEach((text, i) => {
      if (!CONSTRUCT.test(text)) return;
      const t = text.trim();
      if (/^(\*|\/\/|\/\*)/.test(t)) return;
      if (/^["'`][^"'`]*\{/.test(t)) return;
      out.push({
        file,
        line: i + 1,
        text: t,
        near: lines.slice(Math.max(0, i - 4), i + 5).join("\n"),
      });
    });
  }
  return out;
}

describe("every pop-up the code can build gets Report (issue 81)", () => {
  const skip = skipped();
  const all = sites();

  it("finds the pop-ups (the scan sees the code)", () => {
    expect(skip.length).toBeGreaterThan(0);
    expect(all.some((s) => s.file.startsWith("src/ui/"))).toBe(true);
    expect(all.some((s) => s.file.startsWith("packages/den-ui/"))).toBe(true);
  });

  it("each is the injector's or draws its own", () => {
    const missing: string[] = [];
    for (const s of all) {
      const own = OWN.find(
        (o) => o.file === s.file && s.near.includes(o.anchor),
      );
      if (own) {
        if (
          own.mark &&
          !own.mark.test(fs.readFileSync(path.join(ROOT, s.file), "utf-8"))
        )
          missing.push(
            `${s.file}:${s.line} (${own.why}): no ${own.mark} in the file`,
          );
        continue;
      }
      const isSkipped = skip.some((c) =>
        new RegExp(`\\b${c}(?![\\w-])`).test(s.near),
      );
      if (!LAYER.test(s.text))
        missing.push(
          `${s.file}:${s.line}: the injector can't see it: ${s.text}`,
        );
      else if (isSkipped)
        missing.push(`${s.file}:${s.line}: the injector skips it: ${s.text}`);
    }
    expect(missing).toEqual([]);
  });

  it("each skipped class is one that draws its own (OWN)", () => {
    const anchors = OWN.map((o) => o.anchor);
    const loose = skip.filter(
      (c) =>
        !anchors.includes(c) &&
        !(c.startsWith("den-rail") && anchors.includes("railBox")),
    );
    expect(loose).toEqual([]);
  });

  it("every page starts the injector", () => {
    const shell = fs.readFileSync(
      path.join(PUBLIC, "../../../page-frame/ui/shell.js"),
      "utf-8",
    );
    expect(shell).toMatch(/startReportInjector\(/);
    const pages = browserEntries(PUBLIC).filter(
      (f) => f.endsWith(".html") && f !== "settings.html",
    );
    expect(pages.length).toBeGreaterThan(0);
    expect(
      pages.filter(
        (f) =>
          !fs
            .readFileSync(path.join(PUBLIC, f), "utf-8")
            .includes("/page-frame/ui/shell.js"),
      ),
    ).toEqual([]);
  });

  it("the injector's layers are the ones this test counts as seen", () => {
    const src = fs.readFileSync(INJECT, "utf-8");
    const layers = /export const LAYERS =\s*'([^']+)'/.exec(src)?.[1];
    expect(layers).toBe(
      'dialog[open], [role="dialog"], [role="alertdialog"], .den-drawer',
    );
  });
});
