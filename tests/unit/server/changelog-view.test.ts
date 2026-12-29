import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import {
  buildRichHtml,
  changelogView,
} from "../../../packages/den-ui/src/whatsnew.js";

const entries = [
  { version: "0.3.0" },
  { version: "0.2.4" },
  { version: "0.2.3" },
];

describe("changelogView", () => {
  it("shows only the newest release by default", () => {
    const v = changelogView(entries, false);
    expect(v.shown.map((e) => e.version)).toEqual(["0.3.0"]);
    expect(v.toggle).toEqual({
      label: "Show all versions (2 earlier)",
      expanded: false,
    });
  });

  it("lists every version when expanded, and offers to collapse", () => {
    const v = changelogView(entries, true);
    expect(v.shown.map((e) => e.version)).toEqual(["0.3.0", "0.2.4", "0.2.3"]);
    expect(v.toggle).toEqual({ label: "Show latest only", expanded: true });
  });

  it("singular wording for one earlier version; no button with none", () => {
    expect(changelogView(entries.slice(0, 2), false).toggle?.label).toBe(
      "Show all versions (1 earlier)",
    );
    expect(changelogView(entries.slice(0, 1), false).toggle).toBeNull();
    expect(changelogView([], false)).toEqual({ shown: [], toggle: null });
  });

  it("What's new renders through it and opens collapsed", () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, "../../../packages/den-ui/src/whatsnew.js"),
      "utf-8",
    );
    expect(src).toMatch(/changelogView\(entries, showAll\)/);
    expect(src).toMatch(
      /export function openWhatsNew\(\) \{[\s\S]{0,900}?\n {2}showAll = false;/,
    );
    expect(src).toMatch(/aria-expanded/);
    expect(src).toMatch(/dialogHtml\(\{\s*kind: "panel",\s*id: "cl-overlay",/);
    expect(src).toMatch(
      /report: report \|\| "",[\s\S]{0,200}actions: \[[\s\S]{0,120}type: "button",[\s\S]{0,160}id: "cl-more"/,
    );
    expect(src).not.toMatch(/cl-footer|cl-box/);
    const header = fs.readFileSync(
      path.resolve(__dirname, "../../../src/page-frame/ui/header.js"),
      "utf-8",
    );
    expect(header).toMatch(
      /window\.openChangelog = function \(\) \{\s*DenUI\.whatsNew\.open\(\);/,
    );
  });

  it("is served to the browser", () => {
    const assets = fs.readFileSync(
      path.resolve(__dirname, "../../../src/page-kit/ui-assets.ts"),
      "utf-8",
    );
    expect(assets).toMatch(/"whatsnew\.js"/);
  });
});

describe("issue 3515: Copy for Slack", () => {
  const at = "/settings#agents.hub_skills";
  const items = (text: string) =>
    Array.from(
      buildRichHtml({
        version: "9.9.9",
        date: "2026-12-29",
        sections: { Fixed: [{ text, sub: [text] }] },
      }).matchAll(/<li>(.*?)<\/li>/g),
      (m) => m[1],
    );

  it.each([
    [`[w](${at}) (\`${at}\`)`, `w (<code>${at}</code>)`],
    [`[w](${at})`, `w (<code>${at}</code>)`],
    [`[w](${at}) (\`/other\`)`, `w (<code>${at}</code>) (<code>/other</code>)`],
    ["[w](//host.test/x)", "[w](//host.test/x)"],
  ])("keeps the label and the path of %s as text", (text, html) => {
    expect(items(text)).toEqual([html, html]);
  });
});
