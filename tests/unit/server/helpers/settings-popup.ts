import type { Locator, Page } from "playwright";
import { openLoaded } from "./page-load.js";

export const PANE_DRAWN = `(() => {
  const pane = document.querySelector("dialog[open] section[data-pane]:not([hidden])");
  const b = pane && pane.lastElementChild;
  return !!b && !b.hasAttribute("data-dn-load") && !b.hasAttribute("data-dn-lazy") && !b.hasAttribute("data-react-pending") && b.children.length > 0;
})()`;

export async function settledPane(p: Page, timeout = 20_000): Promise<void> {
  await p.waitForFunction(PANE_DRAWN, undefined, { timeout });
}

export function openPaneOf(p: Page): Locator {
  return p.locator("dialog[open] section[data-pane]:not([hidden])");
}

export async function openSettingsAt(
  p: Page,
  base: string,
  pane: string,
  o: { project?: string; timeout?: number } = {},
): Promise<Locator> {
  const u = new URL("/", base);
  u.searchParams.set("settings", pane);
  if (o.project) u.searchParams.set("project", o.project);
  await openLoaded(p, base, u.pathname + u.search, async () => {
    await p.goto(u.href);
    await settledPane(p, o.timeout);
  });
  return openPaneOf(p);
}

export async function openSettingRow(
  p: Page,
  base: string,
  key: string,
  o: { project?: string; timeout?: number } = {},
): Promise<Locator> {
  const pane = await openSettingsAt(p, base, key, o);
  const row = pane
    .locator(
      `[data-entry="${key}"], [data-entry^="${key}."], [data-entry^="${key}|"]`,
    )
    .first();
  await row.waitFor({ timeout: o.timeout ?? 20_000 });
  return row;
}

export async function openMore(p: Page): Promise<void> {
  await settledPane(p);
  await openPaneOf(p)
    .locator('.dn-k-morebtn[aria-expanded="false"]')
    .evaluateAll((all) =>
      all.forEach((b) => (b as unknown as { click(): void }).click()),
    );
}

export async function pressFooterSave(p: Page): Promise<void> {
  await p.waitForSelector("den-busy", { state: "detached", timeout: 15_000 });
  const save = p.locator('dialog[open] [data-dn-foot="save"]');
  await save.and(p.locator(":not([disabled])")).waitFor({ timeout: 15_000 });
  await save.click();
}

export async function footerSaved(p: Page, saved: string): Promise<void> {
  await p.waitForFunction(
    `document.querySelector("dialog[open] [data-dn-savestatus]")?.textContent === ${JSON.stringify(saved)}`,
    undefined,
    { timeout: 15_000 },
  );
}
