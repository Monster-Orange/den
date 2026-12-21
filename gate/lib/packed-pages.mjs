// Coach and Settings on the installed package (Refs #3318).
export const issue = 3318;
export const clauses = [
  "Coach: its page body is drawn",
  "the menu shows the Coach count the server gives (2 unseen findings)",
  "Settings: its script draws the Agents pane",
  "no script or stylesheet on those pages answers 404",
];
export const matrix = { browsers: ["chromium"], widths: [1280] };
export const timeoutMs = 120000;

const COACH = "/server-agent?tab=coach";
const SETTINGS = "/?settings=agents.skill_packs.pstack";
const DRAWN = "#sa-coach .co-body > *";
const BADGE = 'a[href*="tab=coach"] .den-bdg';
const MOUNTED = "dialog[open] [data-react-pane]";

const seen = async (loc, ms = 20000) => {
  await loc
    .first()
    .waitFor({ state: "attached", timeout: ms })
    .catch(() => {});
  return loc.count();
};

export async function run(ctx) {
  const p = ctx.page;
  const missing = new Set();
  p.on("response", (r) => {
    if (
      r.status() === 404 &&
      ["script", "stylesheet"].includes(r.request().resourceType())
    )
      missing.add(new URL(r.url()).pathname);
  });
  // The count needs findings, which a new test install has none of: the browser is told of two. Nothing is written.
  await p.route("**/api/coach/worth*", (route) =>
    route.fulfill({
      json: { on: true, ranAt: new Date(0).toISOString(), unseen: [{}, {}] },
    }),
  );
  await ctx.goto(p, COACH);
  const coach = await seen(p.locator(DRAWN));
  await ctx.shot("3318-coach");
  await ctx.goto(p, "/");
  const badge = p.locator(BADGE);
  const count = (await seen(badge))
    ? ((await badge.first().textContent())?.trim() ?? null)
    : null;
  await ctx.goto(p, SETTINGS);
  const settings = await seen(p.locator(MOUNTED));
  await ctx.shot("3318-settings");
  return { coach, count, settings, missing: [...missing] };
}

export function expect(cells) {
  const rs = cells.map((c) => c.result);
  const all = (f) => rs.length > 0 && rs.every(f);
  const say = (f) => rs.map(f).join("; ");
  return [
    {
      clause: clauses[0],
      ok: all((r) => r.coach > 0),
      detail: say((r) => `${r.coach} elements in the Coach body`),
    },
    {
      clause: clauses[1],
      ok: all((r) => r.count === "2"),
      detail: say((r) => `menu count ${r.count ?? "not shown"}`),
    },
    {
      clause: clauses[2],
      ok: all((r) => r.settings > 0),
      detail: say((r) => `${r.settings} script-drawn panes`),
    },
    {
      clause: clauses[3],
      ok: all((r) => r.missing.length === 0),
      detail: say((r) => `404: ${r.missing.join(" ") || "none"}`),
    },
  ];
}
