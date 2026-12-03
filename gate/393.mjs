/* eslint-env browser */
export const issue = 393;
export const clauses = [
  "not signed in, the row shows a Sign in button that opens Den's own sign-in page",
  "signed in, the row has Sign out and no Sign in",
  "no Settings string tells the person to run, type or paste a command",
  "en/es/ja",
];
export const matrix = { browsers: ["chromium", "webkit"], widths: [1280] };
export const timeoutMs = 120000;

const ROWS = "dialog#dn-settings .dn-k[data-entry]";
const VERB =
  "(run|type|paste|enter|ejecuta|escribe|pega|実行|入力|貼り付け)";

const chores = ([sel, verb]) =>
  [...document.querySelectorAll(sel)].flatMap((row) => {
    const id = row.getAttribute("data-entry");
    const inCode = [...row.querySelectorAll("code")]
      .filter((c) => {
        const before = c.previousSibling?.textContent ?? "";
        return new RegExp(`\\b${verb}\\b\\s*:?\\s*$`, "i").test(before);
      })
      .map(
        (c) =>
          `${id}: …${(c.previousSibling?.textContent ?? "").slice(-30)}${c.textContent}`,
      );
    const inTicks = [
      ...(row.textContent ?? "").matchAll(
        new RegExp(`\\b${verb}\\b\\s*:?\\s*\`[^\`]+\``, "gi"),
      ),
    ].map((m) => `${id}: …${m[0]}`);
    return [...inCode, ...inTicks];
  });

const PANES = [
  "/?settings=general",
  "/?settings=defaults",
  "/?settings=workspace.name",
];

export const readOnly = true;

export async function setup() {
  return {};
}

export async function run(ctx) {
  const tag = `${ctx.browser}-${ctx.width}`;
  const r = {};
  await ctx.goto(ctx.page, "/?settings=cli.signin");
  const out = 'dialog[open] [data-dn-action="cli.signin|signout"]';
  const inn = 'dialog[open] [data-dn-action="cli.signin|signin"]';
  await ctx.page
    .locator(`${out}, ${inn}`)
    .first()
    .waitFor({ timeout: 20000 })
    .catch(() => {});
  r.inSignout = await ctx.page.locator(out).count();
  r.inSignin = await ctx.page.locator(inn).count();
  await ctx.shot(`signed-in-${tag}`);
  r.chores = [];
  r.rows = 0;
  for (const pane of PANES) {
    await ctx.goto(ctx.page, pane);
    await ctx.page
      .waitForSelector(ROWS, { timeout: 15000 })
      .catch(() => {});
    r.chores.push(...(await ctx.page.evaluate(chores, [ROWS, VERB])));
    r.rows += await ctx.page.locator(ROWS).count();
  }
  return r;
}

export function expect(cells) {
  const all = (f) => cells.every(({ result }) => f(result));
  const d = (f) =>
    cells.map(({ cell, result }) => `${cell.browser}: ${f(result)}`).join("; ");
  const shots = (p) =>
    cells.map(({ cell }) => `${p}-${cell.browser}-${cell.width}.png`);
  return [
    {
      clause: clauses[0],
      ok: null,
      skip: "needs-loopback-browser",
      detail:
        "through the edge a signed-out browser is sent to /signin before Settings draws; only a loopback browser sees the signed-out row",
    },
    {
      clause: clauses[1],
      ok: all((r) => r.inSignout > 0 && r.inSignin === 0),
      detail: d((r) => `Sign out ${r.inSignout}, Sign in ${r.inSignin}`),
      evidence: shots("signed-in"),
    },
    {
      clause: clauses[2],
      ok: all((r) => r.rows > 0 && r.chores.length === 0),
      detail: d(
        (r) =>
          `${r.rows} rows; ${r.chores.length ? r.chores.join(" | ") : "none tells the person to run a command"}`,
      ),
      evidence: shots("signed-in"),
    },
    {
      clause: clauses[3],
      ok: null,
      skip: "needs-language-switch",
      detail: "reading es and ja means changing the bed's language setting",
    },
  ];
}
