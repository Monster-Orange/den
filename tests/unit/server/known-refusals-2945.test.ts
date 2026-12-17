import { describe, expect, it } from "@jest/globals";
import { apiErrorBody } from "../../../src/ui/server/http-errors.js";
import {
  KNOWN_REFUSALS,
  helpFor,
} from "../../../src/ui/server/known-refusals.js";

const KINDS = ["limit", "wait", "setup", "permission", "known_issue"];
const LANGS = ["en", "es", "ja"] as const;
const CAP = {
  ok: false,
  code: "cap",
  error: "15 agents are running and agents.max_concurrent is 15",
};

describe("issue 2945: the known-refusals list", () => {
  it("the agent cap is the first entry and is a limit", () => {
    expect(Object.keys(KNOWN_REFUSALS)[0]).toBe("cap");
    expect(KNOWN_REFUSALS.cap!.kind).toBe("limit");
  });

  it("every entry builds a help with a kind, a title, a line and one primary action in en, es and ja", () => {
    for (const [code, entry] of Object.entries(KNOWN_REFUSALS)) {
      expect(KINDS).toContain(entry.kind);
      for (const lang of LANGS) {
        const h = helpFor(code, { ...CAP, code }, lang);
        expect(h).not.toBeNull();
        expect(h!.kind).toBe(entry.kind);
        expect(h!.title.length).toBeGreaterThan(0);
        expect(h!.line.length).toBeGreaterThan(0);
        expect(h!.actions.length).toBeGreaterThanOrEqual(1);
        expect(h!.actions.length).toBeLessThanOrEqual(2);
        expect(h!.actions.filter((a) => a.primary)).toHaveLength(1);
        expect(h!.actions[h!.actions.length - 1]!.primary).toBe(true);
        for (const a of h!.actions) {
          expect(a.label.length).toBeGreaterThan(0);
          expect(a.href.startsWith("/")).toBe(true);
          expect(["/agents", "/settings"]).toContain(a.href.split("?")[0]);
        }
      }
    }
  });

  it("the words differ between languages and carry the numbers, never the code or a status", () => {
    const en = helpFor("cap", CAP, "en")!;
    const es = helpFor("cap", CAP, "es")!;
    const ja = helpFor("cap", CAP, "ja")!;
    expect(en.title).toContain("15");
    expect(es.title).toContain("15");
    expect(ja.title).toContain("15");
    expect(new Set([en.title, es.title, ja.title]).size).toBe(3);
    for (const h of [en, es, ja]) {
      expect(h.title + h.line).not.toMatch(/429|max_concurrent/);
    }
  });
});

describe("issue 2945: apiErrorBody adds help for a known code", () => {
  it("the agent cap: kind limit, the two actions, today's fields unchanged", () => {
    const b = apiErrorBody(429, JSON.stringify(CAP), "r1");
    expect(b.ok).toBe(false);
    expect(b.code).toBe("cap");
    expect(b.requestId).toBe("r1");
    expect(b.error).toBe(CAP.error);
    const help = b.help as {
      kind: string;
      actions: { href: string; primary?: boolean }[];
    };
    expect(help.kind).toBe("limit");
    expect(help.actions.map((a) => a.href)).toEqual([
      "/agents",
      "/settings?q=agents.max_concurrent",
    ]);
    expect(help.actions.map((a) => !!a.primary)).toEqual([false, true]);
  });

  it("the language comes from the fourth argument", () => {
    const en = apiErrorBody(429, JSON.stringify(CAP), "r1", "en");
    const ja = apiErrorBody(429, JSON.stringify(CAP), "r1", "ja");
    expect((ja.help as { title: string }).title).not.toBe(
      (en.help as { title: string }).title,
    );
  });

  it("a code that is not in the list has no help", () => {
    const b = apiErrorBody(
      500,
      JSON.stringify({ ok: false, code: "boom", error: "x" }),
      "r1",
    );
    expect(b.help).toBeUndefined();
    expect(apiErrorBody(500, "plain text", "r1").help).toBeUndefined();
  });

  it("a cap whose facts cannot be read (sessions pool, a project's cap) has no help", () => {
    for (const error of [
      "3 sessions are running and sessions.max_concurrent is 3",
      "4 agents are running (den-web)",
      "something else",
    ]) {
      const b = apiErrorBody(
        429,
        JSON.stringify({ ok: false, code: "cap", error }),
        "r1",
      );
      expect(b.help).toBeUndefined();
    }
  });

  it("a help the route sent itself is replaced, so a route cannot claim a known kind", () => {
    const b = apiErrorBody(
      500,
      JSON.stringify({
        ok: false,
        code: "boom",
        error: "x",
        help: { kind: "limit" },
      }),
      "r1",
    );
    expect(b.help).toBeUndefined();
  });
});

describe("issue 2945: the line names the refused action, taken from the request", () => {
  const capWith = (subject?: string) => ({
    ...CAP,
    ...(subject ? { subject } : {}),
  });

  it("two different actions give two different lines in en, es and ja", () => {
    for (const lang of LANGS) {
      const a = helpFor("cap", capWith("Prototyping"), lang)!;
      const b = helpFor("cap", capWith("Reviewing"), lang)!;
      expect(a.line).toContain("Prototyping");
      expect(b.line).toContain("Reviewing");
      expect(a.line).not.toContain("Reviewing");
      expect(a.line).not.toBe(b.line);
    }
  });

  it("the English line is the v5 words for prototyping", () => {
    const line = helpFor("cap", capWith("Prototyping"), "en")!.line;
    expect(line.startsWith("Prototyping ")).toBe(true);
    expect(line.split(". ")).toHaveLength(2);
  });

  it("with no action named the line still reads plainly and names none", () => {
    const h = helpFor("cap", capWith(), "en")!;
    expect(h.line.length).toBeGreaterThan(0);
    expect(h.line).not.toMatch(/undefined|null/);
  });

  it("a subject with markup or a long text is cut to a plain short name", () => {
    const h = helpFor("cap", capWith("<b>x</b>".repeat(40)), "en")!;
    expect(h.line).not.toMatch(/[<>]/);
    expect(h.line.length).toBeLessThan(200);
  });
});
