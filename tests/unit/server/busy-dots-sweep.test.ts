import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { readSettingsSources } from "./helpers/settings-sources.js";
import { browserEntries } from "../helpers/browser-files.js";

const PUBLIC = path.join(process.cwd(), "src", "ui", "server", "public");

const NO_BUTTON: Record<string, string> = {
  "../../../updates/ui/restart-den.js restart-den":
    "asked from a confirm dialog, the menu or the update pill; reconnect mode's pop-up opens at once",
};

function pages(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of browserEntries(PUBLIC))
    if (/\.(js|html)$/.test(f))
      out[f] = fs.readFileSync(path.join(PUBLIC, f), "utf-8");
  return out;
}

function callAt(src: string, open: number): string {
  let d = 0;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (c === "(") d++;
    else if (c === ")" && --d === 0) return src.slice(open, i + 1);
  }
  return src.slice(open);
}

export function busyCalls(
  src: string,
): { action: string; line: number; button: boolean; dotsOff: boolean }[] {
  const out = [];
  const re = /\b(?:busyAction|busy)\s*\(\s*"([\w-]+)"/g;
  for (const m of src.matchAll(re)) {
    const open = src.indexOf("(", m.index!);
    const call = callAt(src, open);
    out.push({
      action: m[1]!,
      line: src.slice(0, m.index!).split("\n").length,
      button:
        /\bbutton\s*:\s*(?!null\b|undefined\b)[\w$]/.test(call) ||
        /[{,]\s*button\s*[,}]/.test(call),
      dotsOff: /\bdots\s*:\s*false\b/.test(call),
    });
  }
  return out;
}

function progressWords(all: Record<string, string>): Set<string> {
  const keys = new Set<string>();
  for (const src of Object.values(all))
    for (const m of src.matchAll(/"([\w.-]+)":\s*"([^"\n]*)"/g))
      if (/(…|\.\.\.)\s*$/.test(m[2]!)) keys.add(m[1]!);
  return keys;
}

const BUTTONISH = /^(b|btn|go|button|\w*Btn|\w*Button)$/;

export function labelSwaps(src: string, progress: Set<string>): string[] {
  const out: string[] = [];
  const re =
    /\b([\w$]+)\.(?:textContent|innerText|innerHTML)\s*=\s*t\(\s*"([\w.-]+)"/g;
  for (const m of src.matchAll(re))
    if (BUTTONISH.test(m[1]!) && progress.has(m[2]!))
      out.push(`${m[1]}.textContent = t("${m[2]}")`);
  return out;
}

export function postFormsUnwatched(src: string, shellWatches: boolean) {
  const forms = src.match(/<form\b[^>]*\bmethod\s*=\s*["']?post\b/gi) ?? [];
  return shellWatches || /\bwatchForms\s*\(/.test(src) ? [] : forms;
}

describe("issue 698: the sweep can fail (planted buttons)", () => {
  it("a busyAction with no button fails; one with a button passes", () => {
    const planted = `x.busyAction("save", (headers) => api("POST", "/a", {}, { headers }), { vars: {} });`;
    expect(busyCalls(planted)).toEqual([
      { action: "save", line: 1, button: false, dotsOff: false },
    ]);
    expect(
      busyCalls(
        `sh.busyAction("save", run, { button, toastFast: false });\nbusy("open-terminal", run, { button: b })`,
      ).map((c) => c.button),
    ).toEqual([true, true]);
    expect(
      busyCalls(`busyAction("save", run, { button: null })`)[0]!.button,
    ).toBe(false);
  });
  it("dots: false is found", () => {
    expect(
      busyCalls(`busyAction("save", run, { button: b, dots: false })`)[0]!
        .dotsOff,
    ).toBe(true);
  });
  it("a button's label swapped to an in-progress word is found", () => {
    const words = new Set(["busy.saveW"]);
    expect(
      labelSwaps(`btn.textContent = t("busy.saveW");`, words),
    ).toHaveLength(1);
    expect(labelSwaps(`go.textContent = t("busy.saveW");`, words)).toHaveLength(
      1,
    );
    expect(labelSwaps(`msg.textContent = t("busy.saveW");`, words)).toEqual([]);
    expect(labelSwaps(`btn.textContent = t("addr.check");`, words)).toEqual([]);
  });
  it("a POST form with nobody watching is found", () => {
    const html = `<form method="post" action="/x"><button>Go</button></form>`;
    expect(postFormsUnwatched(html, false)).toHaveLength(1);
    expect(postFormsUnwatched(html, true)).toEqual([]);
    expect(postFormsUnwatched(`<form method="get">`, false)).toEqual([]);
  });
});

describe("issue 698: every Den button that waits shows the kit's dots", () => {
  const all = pages();

  it("1, 2. every busyAction holds its button with dots (or says why it has none)", () => {
    const bad: string[] = [];
    const used = new Set<string>();
    for (const [f, src] of Object.entries(all)) {
      if (f === "../../../page-kit/ui/busy-den.js") continue;
      for (const c of busyCalls(src)) {
        const key = `${f} ${c.action}`;
        if (c.dotsOff) bad.push(`${f}:${c.line} ${c.action}: dots: false`);
        if (c.button) continue;
        if (NO_BUTTON[key]) used.add(key);
        else bad.push(`${f}:${c.line} ${c.action}: no button`);
      }
    }
    expect(bad).toEqual([]);
    expect([...used].sort()).toEqual(Object.keys(NO_BUTTON).sort());
  });

  it("3. no page writes its own in-progress words over a button's label", () => {
    const progress = progressWords({
      ...all,
      "i18n/en.js": fs.readFileSync(path.join(PUBLIC, "i18n/en.js"), "utf-8"),
    });
    expect(progress.has("busy.saveW")).toBe(true);
    const bad: string[] = [];
    for (const [f, src] of Object.entries(all))
      for (const s of labelSwaps(src, progress)) bad.push(`${f}: ${s}`);
    expect(bad).toEqual([]);
  });

  it("4. a plain POST form is watched by the kit (watchForms)", () => {
    const shellWatches = /\bwatchForms\s*\(/.test(
      all["../../../page-frame/ui/shell.js"] ?? "",
    );
    const bad: string[] = [];
    for (const [f, src] of Object.entries(all))
      for (const form of postFormsUnwatched(src, shellWatches))
        bad.push(`${f}: ${form}`);
    expect(bad).toEqual([]);
  });

  it("Den's shell hands the kit's holdDots on, for a wait with its own words", () => {
    expect(all["../../../page-frame/ui/shell.js"]).toMatch(
      /holdDots\s*:\s*function/,
    );
    expect(all["../../../page-kit/ui/busy-den.js"]).toMatch(
      /export\s*\{[^}]*\bholdDots\b/,
    );
  });
});

describe("issue 698: the approval buttons hold the dots", () => {
  const read = (f: string) => fs.readFileSync(path.join(PUBLIC, f), "utf-8");
  const body = (src: string, start: RegExp, end: RegExp) => {
    const a = src.search(start);
    expect(a).toBeGreaterThanOrEqual(0);
    const rest = src.slice(a);
    const b = rest.search(end);
    return b > 0 ? rest.slice(0, b) : rest;
  };

  it("the Allow card's Allow and Deny (apDecide) hold the pressed button's dots", () => {
    const f = body(
      read("../../../page-frame/ui/shell.js"),
      /function apDecide\(/,
      /\n {2}function /,
    );
    expect(f).toMatch(/holdDots\(/);
    expect(f).not.toMatch(/[^\w.$]\$\(/);
  });

  it("Settings' Approve and Deny for a computer hold the button's dots", () => {
    const f = body(
      readSettingsSources(),
      /const act = \(btn, path, body\) =>/,
      /\n {8}};\n/,
    );
    expect(f).toMatch(/holdDots\?\.\(btn\)/);
  });
});
