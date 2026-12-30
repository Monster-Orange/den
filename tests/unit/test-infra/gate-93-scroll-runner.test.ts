import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as path from "path";

describe("gate 93: a row below the pop-over's visible part", () => {
  it("is scrolled into view before its place is read", () => {
    const js = `
      const { boxOf } = await import("./gate/93.mjs");
      let scrolled = false;
      const el = {
        waitFor: async () => {},
        scrollIntoViewIfNeeded: async () => { scrolled = true; },
        boundingBox: async () => ({ x: 0, y: scrolled ? 100 : 900, width: 10, height: 10 }),
      };
      console.log((await boxOf({}, {}, el, "long")).box.y);
    `;
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", js], {
      cwd: path.resolve(__dirname, "../../.."),
      encoding: "utf8",
      timeout: 60_000,
    });
    expect([r.status, r.stdout.trim()]).toEqual([0, "100"]);
  });
});
