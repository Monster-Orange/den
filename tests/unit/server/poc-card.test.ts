import { describe, expect, it } from "@jest/globals";
import {
  initials,
  pocCardHtml,
} from "../../../src/ui/server/public/poc-card.js";

const t = (key: string) => `[${key}]`;
const agent = (id: string, name: string, session = 1) => ({
  id,
  name,
  session,
});
const standing = (
  poc: string | null,
  agents = [agent("lead", "Shop Lead")],
) => ({
  poc,
  agents,
});
const acts = (html: string) =>
  [...html.matchAll(/data-act="([^"]+)"/g)].map((m) => m[1]);

describe("issue 2435: the point of contact on the project page", () => {
  it("shows the chosen agent, its session, and Message and Change", () => {
    const html = pocCardHtml(
      standing("lead", [
        agent("lead", "Shop Lead", 4),
        agent("rev", "Shop Reviewer"),
      ]),
      { t, state: "running" },
    );
    expect(html).toContain('data-poc="lead"');
    expect(html).toContain('data-poc-session="4"');
    expect(html).toContain('data-poc-state="running"');
    expect(acts(html)).toEqual(
      expect.arrayContaining(["poc-message", "poc-change"]),
    );
  });

  it("offers only the standing agents in the picker, the chosen one selected", () => {
    const html = pocCardHtml(
      standing("rev", [
        agent("lead", "Shop Lead"),
        agent("rev", "Shop Reviewer"),
      ]),
      { t },
    );
    expect(
      [...html.matchAll(/<option value="([^"]*)"( selected)?/g)].map((m) => [
        m[1],
        !!m[2],
      ]),
    ).toEqual([
      ["", false],
      ["lead", false],
      ["rev", true],
    ]);
  });

  it("with none chosen there is nobody to message, only Change", () => {
    const html = pocCardHtml(standing(null), { t });
    expect(html).toContain('data-poc=""');
    expect(acts(html)).toContain("poc-change");
    expect(acts(html)).not.toContain("poc-message");
  });

  it("a failed save keeps the picker open with the reason under it", () => {
    const html = pocCardHtml(standing(null), { t, error: "not_standing" });
    expect(html).toMatch(/data-panel="change">/);
    expect(html).toMatch(/role="alert">not_standing</);
    expect(html).toContain('aria-expanded="true"');
  });

  it("a project with no standing agent has no card", () => {
    expect(pocCardHtml(standing(null, []), { t })).toBe("");
    expect(pocCardHtml(null, { t })).toBe("");
  });

  it("an agent's name is text, never markup", () => {
    const html = pocCardHtml(
      standing("lead", [agent("lead", '<img src=x onerror="a()">')]),
      { t },
    );
    expect(html).not.toContain("<img");
    expect(initials("Shop Lead")).toBe("SL");
  });
});
