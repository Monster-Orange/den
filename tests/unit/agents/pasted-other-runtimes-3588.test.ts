import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "@jest/globals";
import { sendFirstInstruction } from "../../../src/agents/input-cli.js";

const TEXT = "hello agent";
const INPUT: Record<string, [string, string]> = {
  codex: ["› Ask Codex to do anything", `› ${TEXT}`],
  gemini: [">   Type your message or @path/to/file", `>   ${TEXT}`.padEnd(38)],
  grok: ["┃ >", `┃ > ${TEXT}`],
};

function pane(runtime: string, late: boolean) {
  const dir = mkdtempSync(path.join(tmpdir(), "den-3588r-"));
  const idle = readFileSync(
    `tests/fixtures/agent-screens/${runtime}/idle-prompt.txt`,
    "utf8",
  ).replace(/\r?\n/g, "\r\n");
  const [empty, full] = INPUT[runtime]!;
  expect(idle).toContain(empty);
  const written: string[] = [];
  const box = { text: "", stalled: late };
  const client = {
    list: async () => [{ ref: { id: "s3588" }, exited: false }],
    scrollback: async () =>
      Buffer.from(
        `\x1b[2J\x1b[H${box.text && !box.stalled ? idle.replace(empty, full) : idle}`,
        "utf-8",
      ),
    write: (_id: string, b: Buffer) => {
      const k = b
        .toString("utf-8")
        .replaceAll("\u001b[200~", "")
        .replaceAll("\u001b[201~", "");
      written.push(k);
      box.text = k === "\r" || k === "\x15" ? "" : box.text + k;
    },
    close: () => undefined,
  };
  const send = () =>
    sendFirstInstruction(
      {
        connectExisting: async () => client,
        stateDir: () => dir,
      } as unknown as Parameters<typeof sendFirstInstruction>[0],
      "s3588",
      runtime,
      TEXT,
      { quietMs: 5, maxMs: 40 },
    );
  const done = () => rmSync(dir, { recursive: true, force: true });
  return { written, box, send, done };
}

describe("issue 3588: other runtimes' idle screens are not more text in the box", () => {
  it.each(Object.keys(INPUT))(
    "%s takes a short message, once, on a first try",
    async (runtime) => {
      const p = pane(runtime, false);
      try {
        await p.send();
        expect(p.written).toEqual([TEXT, "\r"]);
      } finally {
        p.done();
      }
    },
    60_000,
  );

  it.each(Object.keys(INPUT))(
    "%s takes a short message, once, on a repeated try",
    async (runtime) => {
      const p = pane(runtime, true);
      try {
        await p.send();
        p.box.stalled = false;
        await p.send();
        expect(p.written).toEqual([TEXT, "\r"]);
      } finally {
        p.done();
      }
    },
    60_000,
  );
});
