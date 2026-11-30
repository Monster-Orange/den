import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as vm from "vm";
import type { Approval } from "../../../src/ui/server/approvals.js";
import { heldWaiting } from "../../../src/ui/server/held-bell.js";
import { GateStore } from "../../../src/shared/gates/store.js";
import { gateBoxOps } from "../../../src/ui/server/gate-routes.js";
import { UI_LANGUAGES } from "../../../src/shared/ui-language.js";

type Table = Record<string, string>;
type Lines = (a: unknown) => string[];
const PUBLIC = path.join(process.cwd(), "src", "ui", "server", "public");

function shellFor(lang: string): {
  messages: Record<string, Table>;
  lines: Lines;
} {
  const window: Record<string, unknown> = {};
  const document = {
    getElementById: () => null,
    documentElement: { lang },
    addEventListener: () => {},
  };
  const ctx = vm.createContext({ window, document, Intl });
  const files = [
    ...UI_LANGUAGES.filter((l) => l !== "en").map((l) => `i18n/${l}.js`),
    "../../../page-frame/ui/shell.js",
  ];
  for (const f of files)
    try {
      vm.runInContext(fs.readFileSync(path.join(PUBLIC, f), "utf-8"), ctx, {
        filename: f,
      });
    } catch {
      /* empty */
    }
  return {
    messages: window.denMessages as Record<string, Table>,
    lines: window.denApDetailLines as Lines,
  };
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-bar-"));
const g = globalThis as unknown as { window?: unknown };
const had = g.window;
afterAll(() => {
  g.window = had;
  fs.rmSync(tmp, { recursive: true, force: true });
});

const ID = "bbbbbbbbbbbbbbbb";
let held: Record<string, unknown>;
beforeAll(async () => {
  const ops = gateBoxOps({
    store: () => new GateStore({ dir: tmp }),
    audit: (() => ({})) as never,
  });
  const c = await ops.set.check({
    box: { name: "box1", ssh: "runner@box1.example", browser_slots: 2 },
  });
  if (!c.ok) throw new Error(c.error);
  const card = c as unknown as {
    summary: string;
    details: string[];
    detailKeys: unknown[];
  };
  const [w] = heldWaiting([
    {
      id: ID,
      action: "gate_box_set",
      summary: card.summary,
      details: card.details,
      detailKeys: card.detailKeys,
      agent: "north-planner",
      state: "pending",
      requestedAt: Date.now() - 60_000,
      expiresAt: Date.now() + 9 * 60_000,
    } as unknown as Approval,
  ]);
  held = w as unknown as Record<string, unknown>;
});

async function needs(lang: string, open: string[] = []): Promise<string> {
  const s = shellFor(lang);
  const t = (k: string) => s.messages[lang]?.[k] ?? s.messages.en[k] ?? k;
  g.window = { denShell: { t }, denApDetailLines: s.lines };
  const { bellPanel } = await import("../../../src/ui/server/public/bell.js");
  const p = bellPanel(
    { groups: [], waiting: [held], unread: 1 },
    { reviews: new Set(open) },
  );
  if (!("sections" in p)) throw new Error("the bell has no sections");
  return p.sections.needs as string;
}

const shown = (html: string): string[] =>
  [
    ...html.matchAll(/<div class="den-bell-detl" data-ap-line>([^<]*)<\/div>/g),
  ].map((m) =>
    m[1]
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, "&"),
  );

describe("the bell's Allow row: Review", () => {
  it("Needs you's entry carries the held write's details lines and their keys", () => {
    expect((held.details as string[]).length).toBeGreaterThan(1);
    expect(held.detailKeys).toHaveLength((held.details as string[]).length);
  });

  it("closed: a Review toggle, the lines hidden; Allow and Deny where they were", async () => {
    const html = await needs("en");
    expect(html).toMatch(
      new RegExp(`data-bell="review" data-ap="${ID}" aria-expanded="false"`),
    );
    expect(html).toMatch(
      /<div class="den-bell-det" data-ap-det id="[^"]+" hidden>/,
    );
    expect([...html.matchAll(/data-bell="(\w+)"/g)].map((m) => m[1])).toEqual([
      "review",
      "allow",
      "deny",
    ]);
    expect(html).toMatch(
      /<\/div><\/span><button[^>]*data-bell="allow"[^>]*>[^<]*<\/button><button[^>]*data-bell="deny"[^>]*>[^<]*<\/button><\/div><\/section>$/,
    );
  });

  it("open: the dialog's own lines, in en, es and ja", async () => {
    for (const lang of UI_LANGUAGES) {
      const html = await needs(lang, [ID]);
      expect(html).toContain(`data-ap="${ID}" aria-expanded="true"`);
      expect(html).not.toMatch(
        /<div class="den-bell-det" data-ap-det id="[^"]+" hidden>/,
      );
      const dialog = shellFor(lang).lines(held);
      expect(dialog.length).toBe((held.details as string[]).length);
      expect(shown(html)).toEqual(dialog);
      const { messages } = shellFor(lang);
      (held.detailKeys as { key: string }[]).forEach((k) =>
        expect(messages[lang][k.key]).toBeDefined(),
      );
      if (lang !== "en") expect(dialog).not.toEqual(held.details as string[]);
    }
  });
});
