import { afterAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  agentDialogKind,
  agentScreenShowsDialog,
} from "../../../src/agents/screen-dialog.js";
import { heldWhyOf } from "../../../src/hub-link/hub-delivery-service.js";
import { writeRecord } from "../../../src/shared/agents/records.js";
import "../../../src/shared/agents/runtimes.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-3037-"));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const deps = (screen: string) =>
  ({
    stateDir: () => dir,
    connectExisting: async () => ({
      list: async () => [{ ref: { id: "s-1" }, exited: false }],
      scrollback: async () => Buffer.from(screen),
      close: () => undefined,
    }),
  }) as never;

writeRecord(dir, {
  id: "coder",
  persona: "den-worker",
  runtime: "den-claude",
  workspace: "den",
  cwd: dir,
  session: { id: "s-1" },
  sessionName: "coder",
  startedAt: "2026-12-17T00:00:00Z",
} as never);

const longOption = `2. Yes, and don't ask again for ${"warren - service_restart (MCP) ".repeat(30)}commands\r\n`;
const dialog = (q: string, option = "  2. Yes, and don't ask again\r\n") =>
  [
    "\x1b[2J\x1b[H",
    "Bash command\r\n  npm test\r\n\r\n",
    `${q}\r\n`,
    "\x1b[36m❯\x1b[0m 1. Yes\r\n",
    option,
    "  3. No, and tell Claude what to do differently (esc)\r\n",
  ].join("");

const ops = {
  agentDialogKind,
  agentScreenShowsDialog,
  heldForDraft: () => false,
};

describe("issue 3037: a held delivery to an agent asking for permission", () => {
  it.each([
    ["a short dialog", dialog("Do you want to proceed?")],
    [
      "a dialog with a long option under the question",
      dialog("Do you want to proceed?", `  ${longOption}`),
    ],
    [
      "a dialog redrawn in place, with no screen clear",
      `${dialog("Do you want to proceed?").replace("\x1b[2J\x1b[H", "")}\x1b[2K\x1b[1A\x1b[2K\x1b[1A${dialog("Do you want to proceed?", `  ${longOption}`).replace("\x1b[2J\x1b[H", "")}`,
    ],
  ])("%s gives the permission code", async (_name, screen) => {
    expect(await heldWhyOf(ops, deps(screen), "coder")).toBe("permission");
  });

  it("a question list that is not a permission question stays not_at_prompt", async () => {
    const list =
      "\x1b[2J\x1b[H\x1b[36m❯\x1b[0m 1. Option one\r\n  2. Option two\r\n  Enter to select\r\n";
    expect(await heldWhyOf(ops, deps(list), "coder")).toBe("not_at_prompt");
  });

  it("a prompt with nothing open gives no held code", async () => {
    expect(await heldWhyOf(ops, deps("\x1b[2J\x1b[H> "), "coder")).toBeNull();
  });
});
