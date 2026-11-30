import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import {
  KIT_FILES,
  UI_MODULES,
  uiModuleFile,
} from "../../../src/ui/server/ui-assets.js";
import { ROUTES } from "../../../src/ui/server/route-classes.js";
import { agentsSource } from "./helpers/agents-source.js";
import { browserEntries } from "../helpers/browser-files.js";

const PUBLIC = path.join(process.cwd(), "src", "ui", "server", "public");

const ownRoute = (u: string) =>
  ROUTES.some((r) => r.path === u && r.methods.includes("GET"));

const DOMAIN_FILE = /^\.\.\/\.\.\/\.\.\/([a-z][a-z0-9-]*)\/ui\//;
const DOMAIN_URL = /^\/([a-z][a-z0-9-]*)\/ui\/([^/]+)$/;

const baseOf = (file: string) => {
  const m = DOMAIN_FILE.exec(file);
  return m ? `/${m[1]}/ui/` : "/";
};

const domainServed = (u: string) => {
  const m = DOMAIN_URL.exec(u);
  return (
    !!m && fs.existsSync(path.join(PUBLIC, "../../..", m[1]!, "ui", m[2]!))
  );
};

const servedAs = (file: string) =>
  (!DOMAIN_FILE.test(file) && uiModuleFile(`/${file}`, PUBLIC)) ||
  path.join(PUBLIC, file);

const importsOf = (file: string) =>
  importsIn(fs.readFileSync(servedAs(file), "utf-8"), baseOf(file));

function importsIn(src: string, base = "/"): string[] {
  return [
    ...src.matchAll(
      /^\s*(?:import|export)\b[^;]*?\bfrom\s+"((?:\/|\.{1,2}\/)[^"]+)"/gm,
    ),
    ...src.matchAll(/^\s*import\s+"((?:\/|\.{1,2}\/)[^"]+)"/gm),
  ].map((m) => new URL(m[1]!, `http://den${base}`).pathname);
}

describe("every page module's URL imports are served", () => {
  const files = browserEntries(PUBLIC).filter((f) => f.endsWith(".js"));

  it("finds the agents page's imports, the By group view's among them", () => {
    expect(importsIn(agentsSource())).toEqual(
      expect.arrayContaining(["/agent-groups.js", "/kit/busy.js"]),
    );
  });

  it("reads a relative ./x.js import as the served /x.js", () => {
    expect(
      importsIn(
        'import { a } from "./settings-common.js";\nimport "./settings-ui-hub.js";\nexport { b } from "/kit/busy.js";\n',
      ),
    ).toEqual(["/settings-common.js", "/kit/busy.js", "/settings-ui-hub.js"]);
  });

  it("reads a domain file's ./x.js import as its own /<domain>/ui/x.js", () => {
    const file = "../../../settings/ui/settings-registry.js";
    expect(
      importsIn('import { a } from "./settings-common.js";\n', baseOf(file)),
    ).toEqual(["/settings/ui/settings-common.js"]);
    expect(domainServed("/settings/ui/settings-common.js")).toBe(true);
    expect(domainServed("/settings/ui/nope.js")).toBe(false);
  });

  it("reads header.js's ../ import of the settings registry as the URL a browser asks for", () => {
    expect(importsOf("../../../page-frame/ui/header.js")).toContain(
      "/settings/ui/settings-registry.js",
    );
  });

  it("reads what the server sends at a URL, not the file of that name", () => {
    expect(servedAs("health-rollup.js")).toBe(
      path.join(PUBLIC, "../../../shared/health/rollup-rule.js"),
    );
  });

  it("each /x.js is in UI_MODULES; each /kit/x in KIT_FILES", () => {
    const missing: string[] = [];
    for (const f of files)
      for (const u of importsOf(f)) {
        if (u.startsWith("/kit/")) {
          if (!KIT_FILES.includes(u.slice("/kit/".length)))
            missing.push(`${f}: ${u}`);
        } else if (!UI_MODULES.includes(u) && !ownRoute(u) && !domainServed(u))
          missing.push(`${f}: ${u}`);
      }
    expect(missing).toEqual([]);
  });
});
