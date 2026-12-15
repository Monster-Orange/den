import { describe, expect, it } from "@jest/globals";
import { viewSwitchHtml } from "../../../src/ui/server/public/agent-groups.js";

const t = (k: string) => k;
const keys = (html: string) =>
  [...html.matchAll(/data-by="([^"]+)"/g)].map((m) => m[1]);
const on = { state: "ok", groups: [] };
const off = { state: "unavailable" };

describe("issue 2435: the Agents list's view switch", () => {
  it("offers need, project, my order and group when Hub groups are on", () => {
    expect(keys(viewSwitchHtml(on, "need", t))).toEqual([
      "need",
      "project",
      "mine",
      "group",
    ]);
  });

  it("offers need, project and my order when they are off", () => {
    expect(keys(viewSwitchHtml(off, "need", t))).toEqual([
      "need",
      "project",
      "mine",
    ]);
  });
});
