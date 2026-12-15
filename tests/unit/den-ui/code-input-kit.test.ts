import { describe, expect, it } from "@jest/globals";
import {
  CROCKFORD,
  codeInputHtml,
  normalizeCode,
} from "../../../packages/den-ui/src/code-input.js";

const attr = (html: string, tag: string, name: string) =>
  html.match(new RegExp(`<${tag}\\b[^>]*\\s${name}="([^"]*)"`))?.[1] ?? null;

describe("den-ui code input: codeInputHtml and normalizeCode", () => {
  it("reads a code as the server does: any case, spaces and dashes dropped, O as 0, I and L as 1", () => {
    expect(normalizeCode("abcd-efgh")).toBe("ABCDEFGH");
    expect(normalizeCode(" k7q 42m ", CROCKFORD, 6)).toBe("K7Q42M");
    expect(normalizeCode("oil0")).toBe("0110");
    expect(normalizeCode("u")).toBe("");
  });

  it("cuts a code to its length", () => {
    expect(normalizeCode("ABCDEFGHJK")).toBe("ABCDEFGH");
  });

  it("a digits-only alphabet keeps digits and asks for the number pad", () => {
    expect(normalizeCode("12a-34", "0123456789", 6)).toBe("1234");
    const html = codeInputHtml({
      label: "Code",
      length: 6,
      alphabet: "0123456789",
    });
    expect(attr(html, "input", "inputmode")).toBe("numeric");
    expect(attr(html, "input", "autocapitalize")).toBeNull();
  });

  it("one field, labelled, with one-time-code autofill and the code's length", () => {
    const html = codeInputHtml({
      id: "c",
      name: "code",
      label: "Sign-in code",
    });
    expect(html.match(/<input\b/g)?.length).toBe(1);
    expect(attr(html, "label", "for")).toBe("c");
    expect(attr(html, "input", "id")).toBe("c");
    expect(attr(html, "input", "name")).toBe("code");
    expect(attr(html, "input", "autocomplete")).toBe("one-time-code");
    expect(attr(html, "input", "maxlength")).toBe("8");
    expect(attr(html, "input", "inputmode")).toBe("text");
    expect(attr(html, "input", "autocapitalize")).toBe("characters");
  });

  it("groups default to two halves, and a host's groups that don't add up fall back to them", () => {
    const dashes = (html: string) => html.match(/den-code-dash/g)?.length ?? 0;
    const boxes = (html: string) =>
      html.match(/data-box\b(?!es)/g)?.length ?? 0;
    expect(dashes(codeInputHtml({ label: "C" }))).toBe(1);
    expect(boxes(codeInputHtml({ label: "C" }))).toBe(8);
    expect(
      boxes(codeInputHtml({ label: "C", length: 6, groups: [3, 3] })),
    ).toBe(6);
    expect(
      dashes(codeInputHtml({ label: "C", length: 6, groups: [2, 2] })),
    ).toBe(1);
  });

  it("the help, the message line and the progress describe the field; the host's words are escaped", () => {
    const html = codeInputHtml({ id: "c", label: "<b>", help: "Type it" });
    expect(attr(html, "input", "aria-describedby")).toBe("c-help c-msg c-said");
    expect(html).toContain("&lt;b&gt;");
    expect(html).not.toContain("<b>");
  });
});
