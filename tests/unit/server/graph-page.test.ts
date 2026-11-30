import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { graphPageHtml } from "../../../src/ui/server/graph-page.js";

const LOCAL_DEV = fs.readFileSync(
  path.join(process.cwd(), "src", "ui", "server", "public", "local-dev.html"),
  "utf-8",
);

describe("graphPageHtml", () => {
  it("names the page graph, in the shell and the title", () => {
    const html = graphPageHtml(LOCAL_DEV);
    expect(html).toContain('<div id="den-shell" data-page="graph"');
    expect(html).not.toContain('data-page="local-dev"');
    expect(html).toContain("<title>__DEN_TITLE__ · Graph</title>");
    expect(html.length).toBe(
      LOCAL_DEV.length -
        "local-dev".length +
        "graph".length -
        "Projects".length +
        "Graph".length,
    );
  });

  it("refuses a page without the markers", () => {
    expect(() => graphPageHtml("<html></html>")).toThrow(/markers/);
  });

  it("local-dev.html hides the list on the Graph page, and draws the graph alone there", () => {
    expect(LOCAL_DEV).toContain("body.den-page-graph .page-main > .sidebar");
    const branch = LOCAL_DEV.slice(
      LOCAL_DEV.indexOf("if (GRAPH_PAGE) {\n            content.innerHTML"),
    );
    expect(branch.slice(0, 600)).toMatch(
      /<div class="graph-panel" id="graph-panel">[\s\S]*renderDepGraph\([^)]*\);\s*return;/,
    );
    expect(LOCAL_DEV).not.toMatch(/\bctab/);
  });
});
