import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { buttonHtml } from "../../../packages/den-ui/src/button.js";
import { KIT_FILES, KIT_PAGE_CSS } from "../../../src/page-kit/ui-assets.js";
import { browserEntries } from "../helpers/browser-files.js";

const SRC = path.join(process.cwd(), "packages", "den-ui", "src");
const DEN_PUBLIC = path.join(process.cwd(), "src", "ui", "server", "public");
const css = () =>
  fs
    .readFileSync(path.join(SRC, "button.css"), "utf-8")
    .replace(/\/\*[\s\S]*?\*\//g, "");

describe("buttonHtml (button.js)", () => {
  it("draws a secondary button by default, the host's label escaped", () => {
    expect(buttonHtml({ label: "Save <now>" })).toBe(
      '<button type="button" class="den-btn">Save &lt;now&gt;</button>',
    );
  });

  it("primary and small are classes on the one button", () => {
    expect(
      buttonHtml({ label: "Go", variant: "primary", size: "sm", id: "go" }),
    ).toBe(
      '<button type="button" class="den-btn primary sm" id="go">Go</button>',
    );
    expect(buttonHtml({ label: "Remove", variant: "danger" })).toBe(
      '<button type="button" class="den-btn danger">Remove</button>',
    );
    expect(
      buttonHtml({
        label: "Go",
        variant: 'danger" onclick="x' as "primary",
        size: "xl" as "sm",
      }),
    ).toBe('<button type="button" class="den-btn">Go</button>');
  });

  it("a submit, a disabled button, and a link drawn as a button", () => {
    expect(buttonHtml({ label: "Save", type: "submit", disabled: true })).toBe(
      '<button type="submit" class="den-btn" disabled>Save</button>',
    );
    expect(buttonHtml({ label: "Open", href: "/a?b=1&c=2" })).toBe(
      '<a class="den-btn" href="/a?b=1&amp;c=2">Open</a>',
    );
    expect(buttonHtml({ label: "Open", href: "/a", disabled: true })).toBe(
      '<a class="den-btn" role="link" aria-disabled="true">Open</a>',
    );
  });

  it("takes data- and aria- attributes only", () => {
    expect(
      buttonHtml({
        label: "More",
        attrs: {
          "data-act": "more",
          "aria-haspopup": "menu",
          onclick: "alert(1)",
          style: "color:red",
          'data-x"y': "z",
        },
      }),
    ).toBe(
      '<button type="button" class="den-btn" data-act="more" aria-haspopup="menu">More</button>',
    );
  });
});

describe("button.css", () => {
  it("is the one .den-btn: base, hover, primary, sm, disabled, link, focus", () => {
    const c = css().replace(/\s+/g, " ");
    const rule = (sel: string) => {
      const at = c.indexOf(`} ${sel} {`);
      if (at < 0 && !c.trimStart().startsWith(`${sel} {`)) return null;
      const from = at < 0 ? c.indexOf(`${sel} {`) : at + 2;
      const body = c.slice(c.indexOf("{", from) + 1, c.indexOf("}", from));
      return body.trim();
    };
    expect(rule(".den-btn")).toBe(
      "box-sizing: border-box; border: 1px var(--edge-style, solid) var(--border); background: var(--surface); border-radius: var(--radius-button); padding: 6px 12px; cursor: pointer; font: inherit; font-weight: 500; white-space: nowrap; color: var(--text); text-decoration: none; display: inline-flex; align-items: center; justify-content: center; gap: 6px;",
    );
    expect(rule(".den-btn[hidden]")).toBe("display: none;");
    expect(
      rule('.den-btn.danger, .den-btn.danger:not([aria-busy="true"]):hover'),
    ).toBe(
      "color: var(--bad); border-color: color-mix(in srgb, var(--bad) 45%, var(--border)); border-width: var(--danger-edge-width, 1px); border-style: var(--danger-edge-style, var(--edge-style, solid));",
    );
    expect(rule('.den-btn:not([aria-busy="true"]):hover')).toBe(
      "border-color: var(--border-strong);",
    );
    expect(rule(".den-btn.primary")).toBe(
      "background: var(--primary-bg, var(--accent-fill)); border-color: var(--primary-border, var(--accent-fill)); color: var(--primary-text, var(--on-accent));",
    );
    expect(rule(".den-btn.sm")).toBe("padding: 2px 9px; font-size: 12.5px;");
    expect(
      rule(
        '.den-btn:disabled, a.den-btn[aria-disabled="true"]:not([aria-busy="true"])',
      ),
    ).toBe(
      "opacity: var(--btn-disabled-opacity, 0.6); cursor: default; color: var(--btn-disabled-text, var(--text));",
    );
    expect(rule("a.den-btn")).toBeNull();
    expect(rule(".den-btn:focus-visible")).toBe(
      "outline: 2px solid var(--focus-ring, var(--accent)); outline-offset: var(--focus-offset, 2px);",
    );
  });

  it("gives a 44px tap on a touch screen without changing the look", () => {
    const c = css();
    const touch = c.slice(c.indexOf("@media (pointer: coarse)"));
    expect(touch).toMatch(/\.den-btn\s*\{\s*position:\s*relative;/);
    expect(touch).toMatch(
      /\.den-btn::after\s*\{[^}]*min-width:\s*var\(--tap\)/,
    );
    expect(touch).toMatch(
      /\.den-btn::after\s*\{[^}]*min-height:\s*var\(--tap\)/,
    );
  });
});

describe("Den keeps no copy of the button", () => {
  it("Den's frame script no longer styles .den-btn itself", () => {
    const shell = fs.readFileSync(
      path.join(DEN_PUBLIC, "../../../page-frame/ui/shell.js"),
      "utf-8",
    );
    expect(shell).not.toMatch(/"\s*(a)?\.den-btn[\s.:,{]/);
  });

  it("no stylesheet or page of Den's starts a rule with .den-btn", () => {
    const own = browserEntries(DEN_PUBLIC)
      .filter((f) => /\.(css|html)$/.test(f))
      .flatMap((f) =>
        fs
          .readFileSync(path.join(DEN_PUBLIC, f), "utf-8")
          .split("\n")
          .map((l, i) => [f, i + 1, l] as const),
      )
      .filter(([, , l]) => /^\s*(a)?\.den-btn[.:[\s,{]/.test(l))
      .map(([f, n, l]) => `${f}:${n}: ${l.trim()}`);
    expect(own).toEqual([]);
  });

  it("no source of Den's draws or styles its own .btn", () => {
    const SRC_DIR = path.join(process.cwd(), "src");
    const files: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(m?[jt]s|html|css)$/.test(e.name)) files.push(p);
      }
    };
    walk(SRC_DIR);
    const draws =
      /(class(Name)?\s*[=:]\s*\\?["'`]|classList\.add\(\s*["'])([^"'`]*\s)?btn(?![\w-])/;
    const styles = /(^|[}\s,;>+~])([a-z]+)?\.btn(?![\w-])[^{}\n]*[,{]/;
    const own = files.flatMap((f) =>
      fs
        .readFileSync(f, "utf-8")
        .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ""))
        .split("\n")
        .flatMap((l, i) =>
          draws.test(l) || styles.test(l)
            ? [
                `${path.relative(SRC_DIR, f)}:${i + 1}: ${l.trim().slice(0, 80)}`,
              ]
            : [],
        ),
    );
    expect(own).toEqual([]);
  });

  it("serves button.css and button.js, and links button.css on every page with the frame", () => {
    expect(KIT_FILES).toContain("button.css");
    expect(KIT_FILES).toContain("button.js");
    expect(KIT_PAGE_CSS).toContain("/kit/button.css");
    expect(KIT_PAGE_CSS[0]).toBe("/kit/button.css");
  });
});
