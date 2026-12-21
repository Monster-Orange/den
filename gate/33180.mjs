import * as check from "./lib/packed-pages.mjs";
export {
  clauses,
  matrix,
  timeoutMs,
  expect,
  setup,
} from "./lib/packed-pages.mjs";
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
