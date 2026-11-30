import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { dialogHtml, dialogWord } from "../../../packages/den-ui/src/dialog.js";

const ROOT = path.join(__dirname, "../../..");
const CLOSE = dialogWord("close");
const PANEL = {
  kind: "panel",
  id: "p1",
  title: "Service",
  body: "<p>x</p>",
} as const;

const closeButton = (html: string): string => {
  const m = /<button[^>]*data-dk="close"[^>]*>[\s\S]*?<\/button>/.exec(html);
  if (!m) throw new Error("no close button in the header");
  return m[0];
};

describe("issue 2057: the kit dialog's header close is a ✕ named Close", () => {
  it("shows a ✕ hidden from screen readers, named Close, closing as before", () => {
    const b = closeButton(dialogHtml(PANEL));
    expect(b).toContain(`aria-label="${CLOSE}"`);
    expect(b).toMatch(/<span[^>]*aria-hidden="true"[^>]*>✕<\/span>/);
    expect(b.replace(/<[^>]+>/g, "")).toBe("✕");
    expect(b).toMatch(/\bvalue="close"/);
    expect(b).toMatch(/\bclass="[^"]*\bdk-x\b/);
  });

  it("closeLabel names it; the ✕ stays", () => {
    const b = closeButton(dialogHtml({ ...PANEL, closeLabel: "Done" }));
    expect(b).toMatch(/\baria-label="Done"/);
    expect(b.replace(/<[^>]+>/g, "")).toBe("✕");
  });

  it("closeAttrs still add a caller's data attributes, but can't rename or restyle it", () => {
    const b = closeButton(
      dialogHtml({
        ...PANEL,
        closeAttrs: {
          "data-hp-close": true,
          "aria-label": "X",
          title: "X",
          class: "mine",
        },
      }),
    );
    expect(b).toMatch(/\sdata-hp-close(\s|>)/);
    expect(b.match(/aria-label=/g)).toHaveLength(1);
    expect(b).toContain(`aria-label="${CLOSE}"`);
    expect(b).not.toMatch(/\bclass="mine"/);
  });

  it("no product sets the close button's look or name on its own", () => {
    const dirs = [
      path.join(ROOT, "src/ui/server/public"),
      path.join(ROOT, "packages/den-ui/src"),
    ];
    const hits: string[] = [];
    for (const d of dirs)
      for (const f of fs.readdirSync(d).filter((n) => n.endsWith(".js"))) {
        const src = fs.readFileSync(path.join(d, f), "utf-8");
        if (/closeLabel:\s*["'`](×|✕|x|X)["'`]/.test(src))
          hits.push(`${f}: closeLabel is a glyph`);
        for (const m of src.matchAll(/closeAttrs:\s*\{([^}]*)\}/g))
          if (/["']?(aria-label|title|class|style)["']?\s*:/.test(m[1]))
            hits.push(`${f}: closeAttrs sets ${m[1].trim()}`);
      }
    expect(hits).toEqual([]);
  });
});
