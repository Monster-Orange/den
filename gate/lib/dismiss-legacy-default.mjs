export async function dismissLegacyDefault(page, { waitMs = 2500 } = {}) {
  const dlg = page.locator("dialog#ld-dlg[open]");
  try {
    await dlg.waitFor({ state: "visible", timeout: waitMs });
  } catch {
    return false;
  }
  await dlg.locator('button[value="cancel"]').click({ timeout: 5000 });
  await page
    .locator("#ld-dlg")
    .waitFor({ state: "detached", timeout: 5000 })
    .catch(() => {});
  return true;
}
