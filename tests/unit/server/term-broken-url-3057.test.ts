import { describe, expect, it } from "@jest/globals";
import { brokenUrl } from "../../../src/ui/server/public/term-input.js";

const URL_ =
  "https://hub.north.example.com/acme/a/a-fairly-long-record-slug-for-testing-wrap-behaviour#0f3a9c1e-5b2d-4e8f-9a7c-1d2e3f4a5b6c";

const rows =
  (lines: string[], wrapped: number[] = []) =>
  (i: number) =>
    i >= 0 && i < lines.length
      ? { text: lines[i]!.replace(/\s+$/, ""), wrapped: wrapped.includes(i) }
      : undefined;

describe("issue 3057: a URL the program broke over rows itself is one link", () => {
  it("two rows, from either row, with ( before and ). after", () => {
    const cut = 75;
    const lines = [`see (${URL_.slice(0, cut)}`, `${URL_.slice(cut)}). next`];
    for (const y of [0, 1])
      expect(brokenUrl(rows(lines), y)).toEqual({
        url: URL_,
        from: [0, 5],
        to: [1, URL_.length - cut],
      });
  });

  it("an indented message (the agent's own margin) and a row in the middle", () => {
    const lines = [
      `  see ${URL_.slice(0, 36)}`,
      `  ${URL_.slice(36, 76)}`,
      `  ${URL_.slice(76)}`,
      "  after",
    ];
    for (const y of [0, 1, 2])
      expect(brokenUrl(rows(lines), y)).toEqual({
        url: URL_,
        from: [0, 6],
        to: [2, 2 + URL_.length - 76],
      });
    expect(brokenUrl(rows(lines), 3)).toBeNull();
  });

  it("a short URL at a row's end is never joined to the next row's first word", () => {
    const lines = [
      "Opened https://github.com/acme/den/pull/12",
      "and merged it after the checks went green.",
    ];
    expect(brokenUrl(rows(lines), 0)).toBeNull();
    expect(brokenUrl(rows(lines), 1)).toBeNull();
  });

  it("rows the terminal wrapped itself, and a URL on one row, are left to the web-links addon", () => {
    const cut = 75;
    expect(
      brokenUrl(rows([`see ${URL_.slice(0, cut)}`, URL_.slice(cut)], [1]), 0),
    ).toBeNull();
    expect(brokenUrl(rows([`see ${URL_} now`, "next"]), 0)).toBeNull();
  });

  it("only http and https", () => {
    const tail = "x".repeat(60);
    const lines = [`see ftp://example.test/${"a".repeat(50)}`, tail];
    expect(brokenUrl(rows(lines), 0)).toBeNull();
  });

  it("a URL on the next row is its own link, never glued to the row above", () => {
    const hub =
      "https://hub.example.test/acme/a/qa-checklist-admin-branding-page-perf-716-user-level";
    const lines = [`- URL: ${hub}`, hub];
    for (const y of [0, 1]) expect(brokenUrl(rows(lines), y)).toBeNull();
  });

  it("a short row of text before a long word is not a cut URL when the row stops well short of the width", () => {
    const hub =
      "https://hub.example.test/acme/a/qa-checklist-admin-branding-page-perf-716-user-level";
    const lines = [
      `Report: ${hub}`,
      "supercalifragilisticexpialidocious-and-more-words-without-a-break",
    ];
    for (const y of [0, 1]) expect(brokenUrl(rows(lines), y, 120)).toBeNull();
  });
});
