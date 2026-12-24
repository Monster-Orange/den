import { describe, expect, it } from "@jest/globals";
import * as os from "os";
import * as path from "path";
import { markHidden, offerReads } from "../../../src/coach/hidden-paths.js";

const home = os.homedir();
const read = (...paths: string[]) => [{ label: "Read", n: 3, paths }];

describe("issue 3379: what a refused path offers to allow", () => {
  it("a key folder is closed, like Den's own state", () => {
    const [r] = markHidden(read(path.join(home, ".ssh/config")), "/state/den");
    expect(r!.paths).toEqual([{ path: "~/.ssh/config", hidden: true }]);
  });

  it("one offer per folder, a personal folder only the file, none for a closed path", () => {
    const offers = offerReads(
      read(
        "/work/other/logs/a.log",
        "/work/other/logs/b.log",
        path.join(home, "Downloads/n.md"),
        path.join(home, ".ssh/config"),
        "/state/den/audit.jsonl",
      ),
      "/state/den",
    );
    expect(offers).toEqual([
      {
        path: "/work/other/logs",
        shown: "/work/other/logs",
        for: ["/work/other/logs/a.log", "/work/other/logs/b.log"],
      },
      {
        path: path.join(home, "Downloads/n.md"),
        shown: "~/Downloads/n.md",
        file: true,
        for: ["~/Downloads/n.md"],
      },
    ]);
  });

  it("nothing that is already granted, or not a Read", () => {
    const granted = [{ path: "/work/other/logs" }];
    expect(
      offerReads(read("/work/other/logs/a.log"), "/state/den", "", granted),
    ).toEqual([]);
    expect(
      offerReads([{ label: "cd", n: 1, paths: ["/x/y"] }], "/state/den"),
    ).toEqual([]);
  });
});
