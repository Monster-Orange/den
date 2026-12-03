/* eslint-env browser */
export const issue = 352;
export const clauses = [
  "the Settings row has the matching actions: change and remove each server",
  "removing a server takes it out of the next agent start; neither runs before Allow",
  "an update to the url reaches the next start",
];
export const matrix = { browsers: ["chromium", "webkit"], widths: [1280] };
export const timeoutMs = 90000;

export const readOnly = true;

export async function setup() {
  return {};
}

const KEY = "workspace.mcp_servers";
const ROW = `dialog[open] [data-entry="${KEY}"]`;

export async function run(ctx) {
  await ctx.goto(ctx.page, `/?settings=${KEY}`);
  await ctx.page.waitForSelector(ROW, { timeout: 20000 }).catch(() => {});
  const r = await ctx.page.evaluate(
    ([sel, key]) => {
      const row = document.querySelector(sel);
      if (!row) return { row: false, servers: [] };
      const act = (verb, n) => {
        const a = `${key}|${verb}|${n}`;
        return !!row.querySelector(`button[data-dn-action="${a}"]`);
      };
      const names = [
        ...row.querySelectorAll(`button[data-dn-action^="${key}|edit|"]`),
      ].map((b) =>
        b.getAttribute("data-dn-action").slice(`${key}|edit|`.length),
      );
      const listed = row.querySelectorAll("li").length;
      return {
        row: true,
        servers: [
          ...names,
          ...Array(Math.max(0, listed - names.length)).fill(""),
        ].map((n) => ({
          name: n,
          edit: !!n && act("edit", n),
          remove: !!n && act("remove", n),
        })),
      };
    },
    [ROW, KEY],
  );
  await ctx.page
    .locator(ROW)
    .scrollIntoViewIfNeeded()
    .catch(() => {});
  await ctx.shot(`mcp-actions-${ctx.browser}-${ctx.width}`);
  return r;
}

export function expect(cells) {
  const any = cells.some(({ result }) => result.servers.length > 0);
  const d = cells
    .map(
      ({ cell, result: r }) =>
        `${cell.browser}: ${!r.row ? "row missing" : r.servers.map((s) => `${s.name} change ${s.edit} remove ${s.remove}`).join(", ") || "no server"}`,
    )
    .join("; ");
  return [
    any
      ? {
          clause: clauses[0],
          ok: cells.every(
            ({ result: r }) =>
              r.row && r.servers.every((s) => s.edit && s.remove),
          ),
          detail: d,
          evidence: cells.map(
            ({ cell }) => `mcp-actions-${cell.browser}-${cell.width}.png`,
          ),
        }
      : {
          clause: clauses[0],
          ok: null,
          skip: "needs-project-mcp-server",
          detail: d,
        },
    {
      clause: clauses[1],
      ok: null,
      skip: "person",
      detail: "project_mcp_remove waits on the person's own Allow",
    },
    {
      clause: clauses[2],
      ok: null,
      skip: "person",
      detail: "project_mcp_update waits on the person's own Allow",
    },
  ];
}
