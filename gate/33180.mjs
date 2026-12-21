// Proof only (Refs #3318): the same check with the island scripts handed to the browser, so it can be seen to pass.
import * as check from "./lib/packed-pages.mjs";
export { clauses, matrix, timeoutMs, expect } from "./lib/packed-pages.mjs";
export const issue = 33180;

export async function run(ctx) {
  await ctx.page.route("**/islands/*", (route) =>
    route.fulfill({
      path: `/tmp/den-3318-islands/${new URL(route.request().url()).pathname.split("/").pop()}`,
      contentType: "text/javascript",
    }),
  );
  return check.run(ctx);
}
