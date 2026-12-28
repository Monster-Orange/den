import * as path from "path";
import type { BrowserContext } from "playwright";

export async function nameResizeLoops(
  ctx: BrowserContext,
  report: (line: string) => void,
): Promise<void> {
  ctx.on("console", (m) => {
    if (m.text().startsWith("resize-loop-report")) report(m.text());
  });
  await ctx.addInitScript({
    path: path.join(__dirname, "resize-loop-init.js"),
  });
}
