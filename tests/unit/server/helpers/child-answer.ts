import * as fs from "fs";

export const END = "\n<<end>>\n";

export function writeAnswerJs(file: string, expr: string): string {
  return `require("fs").writeFileSync(${JSON.stringify(file)},${expr}+${JSON.stringify(END)})`;
}

export async function readAnswer(
  file: string,
  timeoutMs = 20_000,
  what = "the child",
): Promise<string> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    let text = "";
    try {
      text = fs.readFileSync(file, "utf8");
    } catch {
      /* empty */
    }
    if (text.endsWith(END)) return text.slice(0, -END.length);
    if (Date.now() > end) throw new Error(`${what} never answered`);
    await new Promise((r) => setTimeout(r, 100));
  }
}
