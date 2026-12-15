import * as fs from "fs";
import * as path from "path";
import * as vm from "vm";
import { describe, expect, it } from "@jest/globals";
import { coachApplyFor } from "../../../src/coach/findings.js";
import { UI_LANGUAGES } from "../../../src/shared/ui-language.js";

const KINDS = [
  "msg_repeat",
  "ask_wait",
  "repeat_ask",
  "trivial_ask",
  "relay",
] as const;
const PUBLIC = path.join(process.cwd(), "src", "ui", "server", "public");

const persona = (instructions = "Base.") => ({
  instructions,
  allowedCommands: [],
  shipped: false,
});
const finding = (kind: string) => ({
  kind,
  persona: "worker",
  workspace: "shop",
});

describe("Improve: the other kinds that change a persona", () => {
  it.each(KINDS)("%s adds its marked instruction to the persona", (kind) => {
    const a = coachApplyFor(
      finding(kind),
      () => true,
      () => persona(),
    )!;
    expect(a.action).toBe("persona_update");
    expect(a.args).toMatchObject({ id: "worker", project: "shop" });
    const text = String(a.args.instructions);
    expect(text.startsWith("Base.\n\n")).toBe(true);
    expect(text).toContain(`<!-- coach:${kind} -->`);
    expect(a.add?.length).toBeGreaterThan(20);
    expect(a.args.allowedCommands).toBeUndefined();
  });

  it.each(KINDS)(
    "%s is not offered again once it is in the persona",
    (kind) => {
      const done = persona(`Base.\n\n<!-- coach:${kind} -->\nx`);
      expect(
        coachApplyFor(
          finding(kind),
          () => true,
          () => done,
        ),
      ).toBeUndefined();
    },
  );

  it.each(KINDS)("%s has nothing to change without a persona", (kind) => {
    expect(
      coachApplyFor(
        { kind, workspace: "shop" },
        () => true,
        () => persona(),
      ),
    ).toBeUndefined();
  });

  it("gives each kind its own instruction", () => {
    const adds = KINDS.map(
      (k) =>
        coachApplyFor(
          finding(k),
          () => true,
          () => persona(),
        )!.add,
    );
    expect(new Set(adds).size).toBe(KINDS.length);
  });
});

describe("Improve: every language words the change and its undo", () => {
  function catalogs(): Record<string, Record<string, string>> {
    const window: Record<string, unknown> = { denMessages: {} };
    const ctx = vm.createContext({ window, Intl });
    for (const l of UI_LANGUAGES)
      vm.runInContext(
        fs.readFileSync(path.join(PUBLIC, `i18n/${l}.js`), "utf-8"),
        ctx,
        { filename: `${l}.js` },
      );
    return window.denMessages as Record<string, Record<string, string>>;
  }

  it.each(KINDS)(
    "%s has a change and an undo line in each language",
    (kind) => {
      const all = catalogs();
      for (const lang of UI_LANGUAGES) {
        const change = all[lang]?.[`co.ap.change.${kind}`];
        expect([lang, typeof change]).toEqual([lang, "string"]);
        expect([lang, change!.includes("{persona}")]).toEqual([lang, true]);
        expect([lang, typeof all[lang]?.[`co.ap.rev.${kind}`]]).toEqual([
          lang,
          "string",
        ]);
      }
    },
  );

  it("has the line for a persona other agents share, in each language", () => {
    const all = catalogs();
    for (const lang of UI_LANGUAGES) {
      const line = all[lang]?.["co.im.shared"];
      expect([lang, typeof line]).toEqual([lang, "string"]);
      expect([lang, line!.includes("{agents}")]).toEqual([lang, true]);
    }
  });
});
