import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { getRuntime } from "../../../src/shared/agents/runtime.js";
import "../../../src/shared/agents/runtimes.js";
import {
  dialogKindOnScreen,
  emptyPromptShown,
  typingCheck,
} from "../../../src/shared/agents/trust-prompt.js";

const screens = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, "fixtures", "dialog-closed-2886.json"),
    "utf8",
  ),
) as { open: string; escaped: string; trust: string };
const rt = () => getRuntime("den-claude")!;

describe("issue 2886: the screen after a permission dialog is closed", () => {
  it("reads as the empty prompt, and the two readings agree", () => {
    expect(typingCheck(screens.escaped, rt())).toBe("ok");
    expect(dialogKindOnScreen(screens.escaped, rt())).toBeNull();
    expect(emptyPromptShown(screens.escaped, rt())).toBe(true);
  });

  it.each(["open", "trust"] as const)("never reads so while %s", (name) => {
    expect(emptyPromptShown(screens[name], rt())).toBe(false);
  });

  it("never reads so on a mark with no input box around it", () => {
    expect(emptyPromptShown("> ", rt())).toBe(false);
  });

  it("never reads so without a screen", () => {
    expect(emptyPromptShown("", rt())).toBe(false);
  });
});
