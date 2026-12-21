import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { sharedInstructions } from "../../../src/shared/agents/guardrails.js";

const MARK = "<!-- rule: den-ask -->";

const server = fs.readFileSync(
  path.resolve(__dirname, "../../../src/shared/agents/server-pack/server.md"),
  "utf-8",
);

describe("issue 2978: a project with no Hub group is asked with den_ask", () => {
  it("every persona's rules carry it, naming the tool, with and without a hand-back", () => {
    for (const handback of [true, false]) {
      const t = sharedInstructions(undefined, { handback });
      const at = t.indexOf(MARK);
      expect(at).toBeGreaterThan(-1);
      expect(t.slice(at, at + 400)).toContain("den_ask");
    }
  });

  it("the server agent's guide carries it under Never, with the reply tool", () => {
    const never = server.slice(server.indexOf("## Never"));
    const at = never.indexOf(MARK);
    expect(at).toBeGreaterThan(-1);
    expect(never.slice(at, at + 400)).toContain("den_ask_reply");
  });
});
