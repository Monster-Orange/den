import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";

const PUBLIC = path.join(process.cwd(), "src", "ui", "server", "public");
const read = (f: string) => fs.readFileSync(path.join(PUBLIC, f), "utf-8");

describe("issue 897: no CLI default tag in the project drop-down", () => {
  it("the drop-down's rows carry no ws.focus tag", () => {
    expect(read("../../../page-frame/ui/shell.js")).not.toMatch(
      /t\("ws\.focus"\)/,
    );
  });

  it.each(["../../../page-frame/ui/shell.js", "i18n/es.js", "i18n/ja.js"])(
    "%s carries the default tag's key (issue 2729)",
    (f) => {
      const src = read(f);
      expect(src).toMatch(/"ws\.defaultTag":/);
      expect(src).toMatch(/"ws\.focusFailed":/);
    },
  );

  it("the Projects page tags the default project", () => {
    expect(read("local-dev.html")).toMatch(/wsT\("ws\.defaultTag"/);
  });
});
