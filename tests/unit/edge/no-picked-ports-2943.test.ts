import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";

const here = __dirname;
const files = fs
  .readdirSync(here)
  .filter((f) => f.endsWith(".integration.test.ts"));

describe("issue 2943: no edge test publishes a port it picked and closed", () => {
  it("the edge integration tests exist", () => {
    expect(files.length).toBeGreaterThan(5);
  });

  it.each(files)("%s lets docker choose the host port", (f) => {
    const text = fs.readFileSync(path.join(here, f), "utf8");
    if (text.includes("dockerRunOnFreePort(")) return;
    const fixed = text
      .split("\n")
      .filter((l) => /`127\.0\.0\.1:\$\{\w+\}:\d+`/.test(l));
    expect(fixed).toEqual([]);
  });
});
