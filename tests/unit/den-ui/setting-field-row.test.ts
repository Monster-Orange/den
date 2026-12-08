import { describe, expect, it } from "@jest/globals";
import {
  hydrateSettingField,
  settingFieldHtml,
} from "../../../packages/den-ui/src/setting-field.js";
import * as strings from "../../../packages/den-ui/src/strings.js";

type Table = Record<string, string>;
const { en, es, ja } = strings as unknown as Record<string, Table>;
const VERBS = ["save", "cancel", "delete", "close", "tryAgain"];

const base = {
  id: "folders",
  label: "Folders it may read",
  help: "One folder per line.",
  value: ["~/notes", "~/code"],
  multiline: true,
  placeholder: "~/notes",
};

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

describe("the shared verbs (strings.js)", () => {
  it("Save, Cancel, Delete, Close and Try again are in en, es and ja", () => {
    for (const v of VERBS)
      for (const [lang, t] of Object.entries({ en, es, ja }))
        expect([lang, v, typeof t[`kit.verb.${v}`]]).toEqual([
          lang,
          v,
          "string",
        ]);
    expect(en["kit.verb.tryAgain"]).toBe("Try again");
    expect(es["kit.verb.save"]).toBe("Guardar");
    expect(ja["kit.verb.close"]).toBe("閉じる");
  });
});

describe("settingFieldHtml (setting-field.js)", () => {
  it.each([
    ["en", "Save"],
    ["es", "Guardar"],
    ["ja", "保存"],
  ])("draws the label, box, help, Save and error line in %s", (lang, save) => {
    const h = settingFieldHtml({ ...base, lang });
    expect(h).toMatch(
      /^<div class="den-setfield" id="folders" data-den-setfield>/,
    );
    expect(h).toContain(
      '<label class="den-setfield-l" for="folders-in">Folders it may read</label>',
    );
    expect(h).toContain(
      '<textarea id="folders-in" name="folders" rows="4" placeholder="~/notes" aria-describedby="folders-help folders-err">~/notes\n~/code</textarea>',
    );
    expect(h).toContain(
      '<p class="den-setfield-help" id="folders-help">One folder per line.</p>',
    );
    expect(h).toContain(
      '<p class="den-setfield-err" id="folders-err" role="alert" hidden></p>',
    );
    expect(h).toMatch(
      new RegExp(
        `<button type="button" class="den-btn primary sm" data-den-setfield-save="" disabled>${save}</button>`,
      ),
    );
  });

  it("single-line: an input with the value", () => {
    const h = settingFieldHtml({
      id: "url",
      label: "Address",
      value: "https://a.example",
    });
    expect(h).toContain(
      '<input type="text" id="url-in" name="url" value="https://a.example" aria-describedby="url-err">',
    );
    expect(h).not.toContain("<textarea");
  });

  it("the host's words as { key, vars }, and its own Save words", () => {
    strings.addStrings("en", { "host.f.label": "Folders for {who}" });
    const h = settingFieldHtml({
      ...base,
      lang: "en",
      label: { key: "host.f.label", vars: { who: "Ana" } },
      save: "Save folders",
    });
    expect(text(h)).toContain("Folders for Ana");
    expect(h).toContain(
      'data-den-setfield-save="" disabled>Save folders</button>',
    );
    expect(
      settingFieldHtml({ ...base, lang: "es", save: { verb: "tryAgain" } }),
    ).toContain(
      `data-den-setfield-save="" disabled>${es["kit.verb.tryAgain"]}</button>`,
    );
  });

  it("HTML in a value, a label or help is escaped", () => {
    const h = settingFieldHtml({
      id: "x",
      label: "<b>L</b>",
      help: '<img src=x onerror="1">',
      value: '</textarea><script>alert(1)</script>"',
      placeholder: '"><i>',
      multiline: true,
    });
    expect(h).not.toMatch(/<script|<img|<b>|<i>|<\/textarea><script/);
    expect(h).toContain("&lt;/textarea&gt;&lt;script&gt;");
    expect(h).toContain('placeholder="&quot;&gt;&lt;i&gt;"');
  });

  it("a read-only row with copy draws Copy in place of Save", () => {
    const h = settingFieldHtml({
      ...base,
      readOnly: true,
      copy: true,
      lang: "en",
    });
    expect(h).toMatch(
      /<button type="button" class="den-btn sm" data-den-copy data-lang="en">Copy<\/button>/,
    );
    expect(h).not.toContain("data-den-setfield-save");
    const edit = settingFieldHtml({ ...base, copy: true, lang: "en" });
    expect(edit).not.toContain("data-den-copy");
  });

  it("an error drawn at once, and a row nobody can change", () => {
    const h = settingFieldHtml({
      ...base,
      error: "Not a folder: ~/x",
      readOnly: true,
    });
    expect(h).toContain(
      '<p class="den-setfield-err" id="folders-err" role="alert">Not a folder: ~/x</p>',
    );
    expect(h).toMatch(/<textarea[^>]* readonly/);
    expect(h).not.toContain("data-den-setfield-save");
    expect(h).not.toContain("den-setfield-do");
  });
});

function fakeRow(value: string) {
  const handlers: Record<string, ((e?: unknown) => void)[]> = {};
  const on =
    (el: Record<string, unknown>, name: string) =>
    (t: string, f: (e?: unknown) => void) => {
      (handlers[`${name}:${t}`] ??= []).push(f);
      void el;
    };
  const box: Record<string, unknown> = { value, readOnly: false };
  box.addEventListener = on(box, "box");
  box.removeEventListener = () => {};
  const save: Record<string, unknown> = { disabled: true };
  save.addEventListener = on(save, "save");
  save.removeEventListener = () => {};
  const err: Record<string, unknown> = { hidden: true, textContent: "" };
  const el = {
    querySelector: (s: string) =>
      s.includes("save") ? save : s.includes("err") ? err : box,
    getAttribute: () => null,
    closest: () => null,
  };
  const fire = (k: string) =>
    (handlers[k] ?? []).forEach((f) => f({ preventDefault() {} }));
  return { el, box, save, err, fire };
}

describe("hydrateSettingField: Save follows the value", () => {
  it("disabled until the value changes; back to the saved value, disabled again", () => {
    const r = fakeRow("a\nb");
    hydrateSettingField(r.el as never, { onSave: async () => {} });
    expect(r.save.disabled).toBe(true);
    r.box.value = "a\nb\nc";
    r.fire("box:input");
    expect(r.save.disabled).toBe(false);
    r.box.value = "a\nb";
    r.fire("box:input");
    expect(r.save.disabled).toBe(true);
  });

  it("Save goes through the working pop-up; done, it shows the saved value", async () => {
    const r = fakeRow("a");
    const seen: unknown[] = [];
    const row = hydrateSettingField(r.el as never, {
      onSave: async (v: string, lines: string[]) => {
        seen.push([v, lines]);
        return " a ,b ";
      },
      busy: async (btn: unknown, run: () => Promise<unknown>) => {
        seen.push(btn === r.save ? "pop-up" : "?");
        return run();
      },
    });
    r.box.value = "a\n\n b ";
    r.fire("box:input");
    await row.save();
    expect(seen).toEqual(["pop-up", ["a\n\n b ", ["a", "b"]]]);
    expect(r.box.value).toBe(" a ,b ");
    expect(r.save.disabled).toBe(true);
    expect(r.err.hidden).toBe(true);
  });

  it("a refused save shows its words under the box and keeps Save on", async () => {
    const r = fakeRow("a");
    const row = hydrateSettingField(r.el as never, {
      lang: "es",
      onSave: async () => {
        throw new Error("nope");
      },
      busy: async (_b: unknown, run: () => Promise<unknown>) => run(),
    });
    r.box.value = "b";
    r.fire("box:input");
    await row.save();
    expect(r.err.hidden).toBe(false);
    expect(r.err.textContent).toBe(es["kit.setrow.error"]);
    expect(r.save.disabled).toBe(false);
    r.fire("box:input");
    expect(r.err.hidden).toBe(true);
  });
});

describe("safeId: one shared helper", () => {
  it("is the kit's, beside esc; no component keeps its own copy", async () => {
    const { safeId } = await import("../../../packages/den-ui/src/strings.js");
    expect(safeId("a b/<c>_d-1")).toBe("a-b--c-_d-1");
    expect(safeId(5)).toBe("5");
    const fs = await import("fs");
    const path = await import("path");
    const dir = path.join(__dirname, "../../../packages/den-ui/src");
    const copies = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".js") && f !== "strings.js")
      .filter((f) =>
        /\bconst safeId\s*=|function safeId\s*\(/.test(
          fs.readFileSync(path.join(dir, f), "utf-8"),
        ),
      );
    expect(copies).toEqual([]);
  });
});

describe("issue 2384: a failed save's notice leaves the field usable", () => {
  it("Save sends again while the first failure is still shown, and keeps newer typing", async () => {
    const r = fakeRow("a");
    const sent: string[] = [];
    let answer: () => void = () => {};
    hydrateSettingField(r.el as never, {
      onSave: async (v: string) => void sent.push(v),
      busy: async (_button, run, o) => {
        if (sent.length === 0 && r.box.value === "b") {
          sent.push("failed b");
          o?.onFail?.();
          return new Promise(() => {});
        }
        await new Promise<void>((res) => (answer = res));
        return run();
      },
    });
    r.box.value = "b";
    r.fire("box:input");
    r.fire("save:click");
    r.box.value = "c";
    r.fire("box:input");
    expect(r.save.disabled).toBe(false);
    r.fire("save:click");
    r.box.value = "d";
    answer();
    await new Promise((res) => setTimeout(res, 0));
    expect(sent).toEqual(["failed b", "c"]);
    expect(r.box.value).toBe("d");
    expect(r.save.disabled).toBe(false);
  });
});
