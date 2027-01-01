import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { getRuntime } from "../../../src/shared/agents/runtime.js";
import "../../../src/shared/agents/runtimes.js";
import {
  dialogKindOnScreen,
  trustAnswerKey,
  trustPromptIn,
} from "../../../src/shared/agents/trust-prompt.js";

const screens = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, "fixtures", "dialog-closed-2886.json"),
    "utf8",
  ),
) as { trust: string };
const rt = () => getRuntime("den-claude")!;

describe("issue 2886: the trust screen of Claude Code 2.1.358", () => {
  it("is read as the trust dialog", () => {
    expect(trustPromptIn(screens.trust, rt().trustPrompt)).toBe(true);
    expect(dialogKindOnScreen(screens.trust, rt())).toBe("trust");
  });

  it("is answered by moving down to yes before enter", () => {
    expect(trustAnswerKey(screens.trust, rt().trustPrompt)).toBe("down");
    const onYes = screens.trust
      .replace("\u276f \x1b[4G", "  \x1b[4G")
      .replace("   Yes,", " \u276f Yes,");
    expect(trustAnswerKey(onYes, rt().trustPrompt)).toBe("enter");
  });
});
