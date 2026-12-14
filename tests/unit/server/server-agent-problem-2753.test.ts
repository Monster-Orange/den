import { describe, expect, it } from "@jest/globals";
import { problemOnScreen } from "../../../src/shared/agents/server-agent-problem.js";

const PROMPT = "Select login method:\r\n  1. Account\r\n  2. API key\r\n";
const work = (n: number) =>
  Array.from({ length: n }, (_, i) => `output line ${i}\r\n`).join("");

const at = (state: string, screen: string) =>
  problemOnScreen(state, screen, "den-claude")?.kind;

describe("issue 2753: only what is on the screen now says login", () => {
  it.each([
    ["running", PROMPT, "login"],
    ["running", `${PROMPT}\x1b[2J\x1b[HWelcome back\r\n`, undefined],
    ["running", `${PROMPT}${work(20)}`, undefined],
    ["exited", "Invalid API key · Please run /login\r\n", "login"],
    ["exited", `${PROMPT}\x1b[3Jbye\r\n`, "stopped"],
    ["exited", `Please run /login\r\n${work(20)}`, "stopped"],
  ])("%s, case %#", (state, screen, kind) => {
    expect(at(state, screen)).toBe(kind);
  });
});
