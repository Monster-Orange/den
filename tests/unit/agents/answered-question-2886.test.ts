import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { getRuntime } from "../../../src/shared/agents/runtime.js";
import "../../../src/shared/agents/runtimes.js";
import {
  dialogKindOnScreen,
  screenText,
  typingCheck,
} from "../../../src/shared/agents/trust-prompt.js";

const screens = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, "fixtures", "answered-question-2886.json"),
    "utf8",
  ),
) as {
  answered: string;
  open: string;
  cutAt: { question: string; firstChoice: string };
};

const rt = () => getRuntime("den-claude");
const RULE = "─".repeat(120);
const oldBox = `${RULE}\r\n❯ \r\n${RULE}\r\n`;

describe("issue 2886: a permission question that was answered", () => {
  it("is no longer read as open", () => {
    expect(typingCheck(screens.answered, rt())).toBe("ok");
    expect(dialogKindOnScreen(screens.answered, rt())).toBeNull();
  });
});

describe("issue 2886: a permission question that is still open", () => {
  const open = screens.open;
  const { question, firstChoice: choice } = screens.cutAt;
  const asked = open.indexOf(question);
  const firstChoice = open.indexOf(choice, asked) + choice.length;

  it("is read while drawn whole", () => {
    expect(dialogKindOnScreen(open, rt())).toBe("permission");
  });

  it("is read with an answered one in the scrollback", () => {
    expect(dialogKindOnScreen(`${screens.answered}${open}`, rt())).toBe(
      "permission",
    );
  });

  it("is read when its own row is no longer on the screen", () => {
    const end = open.indexOf("?", asked) + 1;
    const erased = `${open.slice(0, end)}\r\x1b[2K${open.slice(end)}`;
    expect(screenText(erased)).not.toContain(question);
    expect(dialogKindOnScreen(erased, rt())).toBe("permission");
  });

  it("is read when only its first choice is drawn", () => {
    expect(dialogKindOnScreen(open.slice(0, firstChoice), rt())).toBe(
      "permission",
    );
  });

  it("is read when drawn under an input box not yet erased", () => {
    expect(dialogKindOnScreen(oldBox + open.slice(0, firstChoice), rt())).toBe(
      "permission",
    );
  });

  it("is read when drawn over the top of an input box", () => {
    expect(
      dialogKindOnScreen(
        `${oldBox}\x1b[3A\r${open.slice(asked, firstChoice)}`,
        rt(),
      ),
    ).toBe("permission");
  });
});
