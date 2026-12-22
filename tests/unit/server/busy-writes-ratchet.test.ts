import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { browserEntries } from "../helpers/browser-files.js";

const PUBLIC = path.join(process.cwd(), "src", "ui", "server", "public");

const LEFT: Record<string, number> = {
  "agent-helpers.js": 1,
  "agents-keep.js": 1,
  "agents-order-actions.js": 1,
  "agents-page.js": 17,
  "agents-panes.js": 2,
  "agents-rows.js": 1,
  "agents-section.js": 1,
  "appearance.js": 2,
  "bell.js": 1,
  "../../../page-kit/ui/error-page.js": 3,
  "../../../page-kit/ui/signin-parts.js": 1,
  "graph.js": 1,
  "../../../page-frame/ui/header.js": 2,
  "local-dev.html": 14,
  "project-legacy.js": 1,
  "persona-ui.js": 5,
  "release.html": 4,
  "server-agent-page.js": 4,
  "services.html": 3,
  "../../../page-frame/ui/shell.js": 4,
  "svc-panel.js": 1,
  "../../../page-frame/ui/topbar.js": 2,
  "../../../settings/ui/settings-rows-signin.js": 2,
  "../../../settings/ui/settings-ui-devices.js": 5,
  "../../../settings/ui/settings-ui-hub-project.js": 4,
  "../../../settings/ui/settings-ui-hub.js": 1,
  "../../../settings/ui/settings-ui-projects.js": 1,
  "../../../settings/ui/settings-ui-runtimes.js": 1,
};

const NO_SHELL: Record<string, number> = {
  "../../../apps/ui/embed-page.js": 2,
};

const BACKGROUND: Record<string, number> = {
  "alerts.js": 1,
  "../../../coach/ui/coach-count.js": 1,
};
const WRITE =
  /api\(\s*"(?:POST|PUT|PATCH|DELETE)"|method:\s*"(?:POST|PUT|PATCH|DELETE)"/g;
const BUSY_HEADERS = /\{\s*headers\s*,?\s*\}/;

export function writesOffThePopup(src: string): number {
  let n = 0;
  for (const m of src.matchAll(WRITE)) {
    const call = src.slice(m.index!, m.index! + 300).split(";")[0]!;
    if (!BUSY_HEADERS.test(call)) n++;
  }
  return n;
}

describe("BUSY-1: writes sent outside busyAction, counted", () => {
  it("counts a write without the pop-up's headers, and not one with them", () => {
    expect(writesOffThePopup('api("POST", "/api/x", {});')).toBe(1);
    expect(
      writesOffThePopup('fetch("/api/x", { method: "POST", body: "{}" });'),
    ).toBe(1);
    expect(
      writesOffThePopup(
        'run: (headers) =>\n  api("POST", "/api/x", {}, {\n    headers,\n  }),',
      ),
    ).toBe(0);
    expect(writesOffThePopup('api("GET", "/api/x");')).toBe(0);
  });

  it("each page script has exactly its number of writes outside busyAction", () => {
    const now: Record<string, number> = {};
    for (const f of browserEntries(PUBLIC).filter(
      (x) => x.endsWith(".js") || x.endsWith(".html"),
    )) {
      const n = writesOffThePopup(
        fs.readFileSync(path.join(PUBLIC, f), "utf-8"),
      );
      if (n) now[f] = n;
    }
    expect(now).toEqual({ ...LEFT, ...NO_SHELL, ...BACKGROUND });
  });

  it("a script exempt for having no shell really has none", () => {
    for (const f of Object.keys(NO_SHELL)) {
      const src = fs.readFileSync(path.join(PUBLIC, f), "utf-8");
      expect(src).not.toMatch(/denShell|busyAction/);
    }
  });
});
