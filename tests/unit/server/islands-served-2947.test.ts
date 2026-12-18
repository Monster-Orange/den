import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { routeClass } from "../../../src/sign-in/route-classes.js";
import { islandFile, serveUiAsset } from "../../../src/page-kit/ui-assets.js";

let root = "";
let pub = "";

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "den-islands-"));
  pub = path.join(root, "public");
  fs.mkdirSync(path.join(pub, "islands", "deeper"), { recursive: true });
  fs.writeFileSync(path.join(pub, "islands", "settings.js"), "export {};\n");
  fs.writeFileSync(
    path.join(pub, "islands", "chunk-ABC123.js"),
    "export {};\n",
  );
  fs.writeFileSync(path.join(pub, "islands", "deeper", "x.js"), "export {};\n");
  fs.writeFileSync(path.join(pub, "islands", "notes.md"), "# notes\n");
  fs.writeFileSync(path.join(root, "outside.js"), "export {};\n");
  fs.symlinkSync(
    path.join(root, "outside.js"),
    path.join(pub, "islands", "linked.js"),
  );
});

afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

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

describe("2947: the page's built islands, served at /islands/<file>", () => {
  it("maps the URL to the islands folder, chunks included", () => {
    expect(islandFile("/islands/settings.js", pub)).toBe(
      path.join(pub, "islands", "settings.js"),
    );
    expect(islandFile("/islands/chunk-ABC123.js", pub)).toBe(
      path.join(pub, "islands", "chunk-ABC123.js"),
    );
  });

  it("serves the file's bytes as JavaScript", () => {
    const res = fakeRes();
    const handled = serveUiAsset(
      res as unknown as Parameters<typeof serveUiAsset>[0],
      "/islands/settings.js",
      pub,
    );
    expect(handled).toBe(true);
    expect(res.status).toBe(200);
    expect(res.headers["Content-Type"]).toMatch(/javascript/);
    expect(res.body.toString()).toBe("export {};\n");
  });

  it.each([
    ["a file that isn't there", "/islands/missing.js"],
    ["a folder under islands/", "/islands/deeper/x.js"],
    ["a link", "/islands/linked.js"],
    ["a step out of islands/", "/islands/../settings.js"],
    ["an encoded step out", "/islands/..%2Foutside.js"],
    ["a kind of file pages don't load", "/islands/notes.md"],
    ["a capital", "/Islands/settings.js"],
  ])("refuses %s", (_why, url) => {
    expect(islandFile(url, pub)).toBeNull();
    const res = fakeRes();
    const handled = serveUiAsset(
      res as unknown as Parameters<typeof serveUiAsset>[0],
      url,
      pub,
    );
    expect(handled && res.status === 200).toBe(false);
  });

  it("is a read-only route, as the page's other modules are", () => {
    expect(routeClass("GET", "/islands/settings.js")).toBe("readonly");
  });
});
