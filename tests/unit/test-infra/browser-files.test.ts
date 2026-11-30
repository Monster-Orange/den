import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { browserEntries, browserRoots } from "../helpers/browser-files.js";

let src = "";
let pub = "";

beforeAll(() => {
  src = fs.mkdtempSync(path.join(os.tmpdir(), "den-browser-files-"));
  pub = path.join(src, "ui", "server", "public");
  fs.mkdirSync(path.join(pub, "i18n"), { recursive: true });
  fs.writeFileSync(path.join(pub, "../../../page-frame/ui/shell.js"), "");
  fs.mkdirSync(path.join(src, "settings", "ui"), { recursive: true });
  fs.writeFileSync(path.join(src, "settings", "ui", "rows.js"), "");
  fs.mkdirSync(path.join(src, "agents"), { recursive: true });
});

afterAll(() => fs.rmSync(src, { recursive: true, force: true }));

describe("the browser files a check reads: public/ and each src/<domain>/ui/", () => {
  it("lists public/ and every domain's ui/ folder, and no other", () => {
    expect(browserRoots(pub)).toEqual([pub, path.join(src, "settings", "ui")]);
  });

  it("names a domain's files from public/, so path.join(PUBLIC, f) reads them", () => {
    const names = browserEntries(pub);
    expect(names).toEqual(
      expect.arrayContaining([
        "../../../page-frame/ui/shell.js",
        "i18n",
        "../../../settings/ui/rows.js",
      ]),
    );
    for (const f of names) expect(fs.existsSync(path.join(pub, f))).toBe(true);
  });
});
