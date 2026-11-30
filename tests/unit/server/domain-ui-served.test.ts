import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { ROUTES, routeClass } from "../../../src/ui/server/route-classes.js";
import {
  domainUiFile,
  serveUiAsset,
} from "../../../src/ui/server/ui-assets.js";

let src = "";
let pub = "";

beforeAll(() => {
  src = fs.mkdtempSync(path.join(os.tmpdir(), "den-domain-ui-"));
  pub = path.join(src, "ui", "server", "public");
  fs.mkdirSync(pub, { recursive: true });
  fs.mkdirSync(path.join(src, "settings", "ui", "deeper"), { recursive: true });
  fs.writeFileSync(
    path.join(src, "settings", "ui", "rows.js"),
    "export const a = 1;\n",
  );
  fs.writeFileSync(
    path.join(src, "settings", "ui", "rows.css"),
    "a { color: red; }\n",
  );
  fs.writeFileSync(
    path.join(src, "settings", "ui", "deeper", "x.js"),
    "export {};\n",
  );
  fs.writeFileSync(path.join(src, "settings", "secret.ts"), "export {};\n");
  fs.writeFileSync(path.join(src, "settings", "ui", "notes.md"), "# notes\n");
  fs.writeFileSync(path.join(src, "outside.js"), "export {};\n");
  fs.symlinkSync(
    path.join(src, "outside.js"),
    path.join(src, "settings", "ui", "linked.js"),
  );
});

afterAll(() => fs.rmSync(src, { recursive: true, force: true }));

function fakeRes() {
  const r = {
    status: 0,
    headers: {} as Record<string, string>,
    body: Buffer.alloc(0),
    writeHead(s: number, h?: Record<string, string>) {
      r.status = s;
      Object.assign(r.headers, h ?? {});
      return r;
    },
    end(b?: Buffer | string) {
      if (b) r.body = Buffer.from(b);
      return r;
    },
  };
  return r;
}

describe("a domain's browser files, served at /<domain>/ui/<file>", () => {
  it("refuses a link, even one inside src/<domain>/ui/", () => {
    expect(domainUiFile("/settings/ui/linked.js", pub)).toBeNull();
  });

  it("maps the URL to src/<domain>/ui/<file>", () => {
    expect(domainUiFile("/settings/ui/rows.js", pub)).toBe(
      path.join(src, "settings", "ui", "rows.js"),
    );
    expect(domainUiFile("/settings/ui/rows.css", pub)).toBe(
      path.join(src, "settings", "ui", "rows.css"),
    );
  });

  it("serves the file's bytes", () => {
    const res = fakeRes();
    const handled = serveUiAsset(
      res as unknown as Parameters<typeof serveUiAsset>[0],
      "/settings/ui/rows.js",
      pub,
    );
    expect(handled).toBe(true);
    expect(res.status).toBe(200);
    expect(res.headers["Content-Type"]).toMatch(/javascript/);
    expect(res.body.toString()).toBe("export const a = 1;\n");
  });

  it.each([
    ["a file that isn't there", "/settings/ui/missing.js"],
    ["a domain that isn't there", "/nowhere/ui/rows.js"],
    ["a folder under ui/", "/settings/ui/deeper/x.js"],
    ["a step out of ui/", "/settings/ui/../secret.ts"],
    ["an encoded step out", "/settings/ui/..%2Fsecret.ts"],
    ["a source file beside ui/", "/settings/secret.ts"],
    ["a kind of file pages don't load", "/settings/ui/notes.md"],
    ["a capital in the domain", "/Settings/ui/rows.js"],
    ["a dotted domain", "/../ui/rows.js"],
  ])("refuses %s", (_why, url) => {
    expect(domainUiFile(url, pub)).toBeNull();
    const res = fakeRes();
    const handled = serveUiAsset(
      res as unknown as Parameters<typeof serveUiAsset>[0],
      url,
      pub,
    );
    expect(handled && res.status === 200).toBe(false);
  });

  it("is a read-only route, as the page's other modules are", () => {
    expect(ROUTES.some((r) => r.path === "/:domain/ui/:file")).toBe(true);
    expect(routeClass("GET", "/settings/ui/rows.js")).toBe("readonly");
  });
});
