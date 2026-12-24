import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as path from "path";
import * as vm from "vm";
import type { Browser, Page } from "playwright";
import { build } from "esbuild";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { settingsShellHtml } from "../../../packages/den-ui/src/settings-shell.js";

const ROOT = path.resolve(__dirname, "../../..");

type Row = Record<string, unknown>;

let browser: Browser | null = null;
let page: Page | null = null;
let renderRow: (row: Row, lang: string) => string = () => "";

beforeAll(async () => {
  const out = await build({
    stdin: {
      contents: `
        import { renderToStaticMarkup } from "react-dom/server";
        import { SettingRowView } from "./packages/den-ui/src/react/index.js";
        export const renderRow = (row, lang) =>
          renderToStaticMarkup(<SettingRowView row={row} lang={lang} />);
      `,
      resolveDir: ROOT,
      loader: "tsx",
    },
    bundle: true,
    write: false,
    platform: "node",
    format: "cjs",
    jsx: "automatic",
    absWorkingDir: ROOT,
    logLevel: "silent",
  });
  const mod = { exports: {} as { renderRow?: typeof renderRow } };
  vm.runInNewContext(
    out.outputFiles[0].text,
    { module: mod, exports: mod.exports, require, process, Intl, Date },
    { filename: "render-rows.js" },
  );
  renderRow = mod.exports.renderRow!;
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
    page = await (await browser.newContext()).newPage();
    await page.goto("about:blank");
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
}, 120_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [] });
});

const NOW = "2025-06-01T00:00:00Z";
const LAST = { at: "2025-01-02T03:04:05Z", by: "ward" };
const base = { now: NOW, zone: "UTC" };

const paneNumber = (id: string, label: string, min: number, max: number): Row => ({
  kind: "text",
  type: "number",
  id,
  label,
  help: "Help",
  value: String(min + 1),
  min,
  max,
  step: 1,
  attrs: { "data-scope": "user" },
  who: ["People signed in to Den"],
  last: null,
});

const PANE_ROWS: Row[] = [
  paneNumber("server.address_check_retries", "Address check retries", 0, 20),
  paneNumber("server.sessions_max", "Sessions at once", 1, 1000),
  paneNumber("server.github_watches_max", "GitHub watches", 1, 1000),
  paneNumber("embed.url_max", "Longest embed link", 64, 1000000),
  {
    kind: "picker",
    id: "server.self_update",
    label: "New versions",
    help: "Help",
    value: "ask",
    attrs: { "data-scope": "user" },
    who: ["People signed in to Den"],
    last: null,
    options: [
      { value: "ask", label: "Ask" },
      { value: "auto", label: "Auto" },
    ],
  },
];

const CASES: [string, Row][] = [
  [
    "toggle with help and a last-changed line",
    {
      ...base,
      kind: "toggle",
      id: "a.tog",
      label: "Bring back",
      help: "Help words",
      checked: true,
      last: LAST,
    },
  ],
  [
    "toggle changed by the person looking",
    {
      ...base,
      kind: "toggle",
      id: "a.you",
      label: "Mine",
      checked: true,
      last: { ...LAST, you: true },
    },
  ],
  [
    "toggle changed by the person looking a moment ago",
    {
      ...base,
      now: "2025-01-02T03:04:15Z",
      kind: "toggle",
      id: "a.younow",
      label: "Mine",
      checked: true,
      last: { ...LAST, you: true },
    },
  ],
  [
    "toggle, plain",
    { kind: "toggle", id: "a.plain", label: "Plain", checked: false },
  ],
  [
    "toggle, never changed",
    { kind: "toggle", id: "a.never", label: "Never", checked: false, last: {} },
  ],
  [
    "instant toggle with help and a line",
    {
      ...base,
      kind: "toggle",
      id: "a.inst",
      label: "Instant",
      help: "Quick",
      checked: true,
      instant: true,
      last: LAST,
    },
  ],
  [
    "text with help and a line",
    {
      ...base,
      kind: "text",
      id: "a.txt",
      label: "Name",
      help: "A name",
      value: "bob",
      last: LAST,
    },
  ],
  [
    "number with bounds, help and a line",
    {
      ...base,
      kind: "text",
      type: "number",
      id: "a.num",
      label: "Count",
      help: "How many",
      value: "4",
      min: 0,
      max: 10,
      step: 1,
      last: LAST,
    },
  ],
  [
    "number in the shape the Agents pane gives it (scope attribute, last is null)",
    {
      kind: "text",
      type: "number",
      id: "agents.resume_batch",
      label: "Agents restarted at a time",
      help: "Help",
      value: "4",
      min: 0,
      max: 1000,
      step: 1,
      attrs: { "data-scope": "user" },
      who: ["People signed in to Den"],
      last: null,
    },
  ],
  [
    "number in the shape the Tests pane gives it",
    {
      kind: "text",
      type: "number",
      id: "server.gate_cpu",
      label: "Unit test runs at once, on this machine",
      help: "How many unit-test runs share this machine.",
      value: "2",
      min: 1,
      max: 64,
      step: 1,
      attrs: { "data-scope": "user" },
      who: ["People signed in to Den"],
      last: null,
    },
  ],
  [
    "toggle in the shape the Tests pane gives it",
    {
      kind: "toggle",
      id: "server.gate_host_only",
      label: "Host only",
      help: "Help",
      checked: true,
      attrs: { "data-scope": "user" },
      who: ["People signed in to Den"],
      last: null,
    },
  ],
  ...PANE_ROWS.map((r): [string, Row] => [`${String(r.id)} in the shape its pane gives it`, r]),
  [
    "number, plain",
    {
      kind: "text",
      type: "number",
      id: "a.n2",
      label: "Plain number",
      value: "2",
    },
  ],
  [
    "select picker with a line",
    {
      ...base,
      kind: "picker",
      id: "a.sel",
      label: "Pick",
      help: "One of many",
      value: "c",
      last: LAST,
      options: ["a", "b", "c", "d", "e", "f", "g"].map((v) => ({
        value: v,
        label: `Option ${v}`,
      })),
    },
  ],
  [
    "segmented picker",
    {
      kind: "picker",
      id: "a.seg",
      label: "Mode",
      value: "y",
      options: [
        { value: "x", label: "X" },
        { value: "y", label: "Y" },
        { value: "z", label: "Z" },
      ],
    },
  ],
  [
    "radio picker",
    {
      ...base,
      kind: "picker",
      id: "a.rad",
      label: "Where",
      value: "two",
      last: LAST,
      options: ["one", "two", "three", "four", "five"].map((v) => ({
        value: v,
        label: `A longer label ${v}`,
      })),
    },
  ],
];

const classicOf = (row: Row): string =>
  settingsShellHtml({
    kind: "settings",
    as: "dialog",
    title: "T",
    lang: "en",
    nav: { groups: [] },
    panes: [{ id: "agents", title: "Agents", rows: [row] }],
    current: "agents",
    base: "/",
    closeHref: "/",
  } as never);

const NORMAL = `(args) => {
  const [html, id] = args;
  const box = document.createElement("div");
  box.innerHTML = html;
  const el = box.querySelector('[data-dn-row][data-entry="' + CSS.escape(id) + '"]');
  if (!el) return "MISSING";
  const walk = (n) => {
    if (n.nodeType === 3) {
      const t = n.textContent.replace(/\\s+/g, " ").trim();
      return t ? JSON.stringify(t) : "";
    }
    if (n.nodeType !== 1) return "";
    const attrs = [...n.attributes].map((a) => a.name + "=" + JSON.stringify(a.value)).sort().join(" ");
    const kids = [...n.childNodes].map(walk).filter(Boolean).join(" ");
    return "<" + n.tagName.toLowerCase() + (attrs ? " " + attrs : "") + ">" + kids + "</>";
  };
  return walk(el);
}`;

const normal = (html: string, id: string): Promise<string> =>
  page!.evaluate(
    `(${NORMAL})(${JSON.stringify([html, id])})`,
  ) as Promise<string>;

describe("2947: a React settings row is the classic row, tag for tag", () => {
  it.each(CASES)("%s", async (_why, row) => {
    if (!page) return;
    const classic = await normal(classicOf(row), String(row.id));
    const react = await normal(renderRow(row, "en"), String(row.id));
    expect(classic).not.toBe("MISSING");
    expect(react).toBe(classic);
  });

  it.each(["agents.resume_batch", "a.sel", "server.self_update"])(
    "issue 3183: %s names its help in the control's description",
    async (id) => {
      if (!page) return;
      const row = CASES.find((c) => c[1].id === id)![1];
      const react = await normal(renderRow(row, "en"), id);
      expect(react).toContain(`aria-describedby="${id}-h"`);
      expect(react).toContain(`id="${id}-h"`);
    },
  );

  it("the comparison fails when a row loses its last-changed line (planted difference)", async () => {
    if (!page) return;
    const row = CASES[0][1];
    const { last: _gone, ...without } = row;
    void _gone;
    const classic = await normal(classicOf(row), String(row.id));
    const react = await normal(renderRow(without, "en"), String(row.id));
    expect(react).not.toBe(classic);
  });

  it("the Tests pane shape fails when one of its rows loses its bounds (planted difference)", async () => {
    if (!page) return;
    const row = CASES.find((c) => c[1].id === "server.gate_cpu")![1];
    const { min: _a, max: _b, ...without } = row;
    void _a;
    void _b;
    const classic = await normal(classicOf(row), String(row.id));
    const react = await normal(renderRow(without, "en"), String(row.id));
    expect(react).not.toBe(classic);
  });

  it.each(PANE_ROWS.map((r) => [String(r.id), r] as [string, Row]))(
    "%s fails the comparison when it loses its help line (planted difference)",
    async (_id, row) => {
      if (!page) return;
      const { help: _h, ...without } = row;
      void _h;
      const classic = await normal(classicOf(row), String(row.id));
      const react = await normal(renderRow(without, "en"), String(row.id));
      expect(react).not.toBe(classic);
    },
  );
});
