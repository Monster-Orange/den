import type { Page } from "playwright";
import { pageImport } from "./page-import.js";

export function shortDots(p: Page, ms = 300): Promise<unknown> {
  return p.evaluate(
    `${pageImport("/kit/busy.js")}.then((m) => { m.configureBusy({ dotsMs: ${Number(ms)} }); return true; })`,
  );
}
