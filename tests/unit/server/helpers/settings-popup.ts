import type { Locator, Page } from "playwright";

export async function settledPane(p: Page, timeout = 20_000): Promise<void> {
  await p.waitForFunction(
    () => {
      const pane = document.querySelector(
        "dialog[open] section[data-pane]:not([hidden])",
      );
      const b = pane?.lastElementChild;
      return (
        !!b &&
        !b.hasAttribute("data-dn-load") &&
        !b.hasAttribute("data-dn-lazy") &&
        b.children.length > 0
      );
    },
    undefined,
    { timeout },
  );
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
  await p.goto(u.href);
  await settledPane(p, o.timeout);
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
