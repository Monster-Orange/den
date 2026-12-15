import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { sharedInstructions } from "../../../src/shared/agents/guardrails.js";

const MARK = "<!-- rule: no-shell-relay -->";

const server = fs.readFileSync(
  path.resolve(__dirname, "../../../src/shared/agents/server-pack/server.md"),
  "utf-8",
);

describe("issue 2677: agents don't relay shell lines through their person", () => {
  it("every persona's rules carry it, with and without a hand-back", () => {
    for (const handback of [true, false])
      expect(sharedInstructions(undefined, { handback })).toContain(MARK);
  });

  it("the server agent's guide carries it under Never", () => {
    expect(server.slice(server.indexOf("## Never"))).toContain(MARK);
  });
});
