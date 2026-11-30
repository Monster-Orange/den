import type { BrowserContext } from "playwright";
import { pinNavFonts } from "../../../../packages/den-ui/inventory/nav-inventory.js";

export async function pinRealContext(c: BrowserContext): Promise<void> {
  await pinNavFonts(c);
}
