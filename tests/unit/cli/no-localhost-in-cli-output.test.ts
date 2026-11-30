import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";

const CLI = path.join(__dirname, "../../../src/projects");
const FILES = ["service-command.ts"];

function printedLines(src: string): { n: number; text: string }[] {
  const out: { n: number; text: string }[] = [];
  const lines = src.split("\n");
  lines.forEach((text, i) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(text)) return;
    if (/localhost/i.test(text) && /(`|"|')/.test(text))
      out.push({ n: i + 1, text: text.trim() });
  });
  return out;
}

describe("CLI output never says localhost (D80)", () => {
  for (const f of FILES) {
    it(`${f} prints no localhost`, () => {
      const src = fs.readFileSync(path.join(CLI, f), "utf-8");
      expect(printedLines(src)).toEqual([]);
    });
  }
});
