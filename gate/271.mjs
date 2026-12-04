/* eslint-env browser */
export const issue = 271;
export const clauses = [
  '"Create a Hub project named <this project\'s name>" is offered beside the picker, with the name editable',
  "when the person is an owner, Den shows Hub's Allow in place and links once it's created",
  "otherwise it says who must approve and links on its own when they do",
  "the same works from the server agent (a held write)",
  "a person links a Den project to a new Hub project from Den alone, and agents in that project see it",
];
export const matrix = { browsers: ["chromium", "webkit"], widths: [1280, 390] };
export const timeoutMs = 120000;

export async function setup() {
  return {};
}

const HUB = "workspace.hub";
const ROWS = `dialog[open] section[data-pane]:not([hidden]) :is([data-entry="${HUB}"], [data-entry^="${HUB}|"], [data-entry^="${HUB}."])`;
const CREATE = `dialog[open] form[data-entry="${HUB}.create"]`;
const ASKS_IN = { browser: "chromium", width: 1280 };

function readRow(ctx) {
  return ctx.page.evaluate(
    ([sel, hub]) => {
      const rows = [...document.querySelectorAll(sel)];
      if (!rows.length) return { row: false };
      const has = (q) => rows.some((x) => x.matches(q) || x.querySelector(q));
      const create = rows.find((x) =>
        x.matches(`[data-entry="${hub}.create"]`),
      );
      const unlink = has(`[data-dn-action="${hub}|unlink"]`);
      const failed = globalThis.denShell?.t?.("hubp.failed");
      const state = has('a[href="/settings#agents.hub"]')
        ? "offline"
        : has('a[href="/settings#agents.hub_link_all"]')
          ? "pick"
          : has("[data-dn-every]")
            ? "creating"
            : create && unlink
              ? "elsewhere"
              : unlink
                ? "linked"
                : create
                  ? "unlinked"
                  : rows.some((x) => (x.textContent ?? "").includes(failed))
                    ? "error"
                    : null;
      const input = create?.querySelector('[name="name"]') ?? null;
      const head = rows.find((x) => x.matches(`[data-entry="${hub}"]`));
      return {
        row: true,
        state,
        picker: !!rows.find((x) => x.matches(`[data-entry="${hub}|pick"]`)),
        createText: create
          ? (
              create.querySelector(":scope > p:not([role])")?.textContent ?? ""
            ).trim()
          : null,
        createSays:
          !!create &&
          !!input &&
          (
            create.querySelector(":scope > p:not([role])")?.textContent ?? ""
          ).trim() ===
            globalThis.denShell?.t?.("hubp.createOpt", {
              name: input.value.replace(/\s+/g, " ").trim(),
            }),
        inputValue: input?.value ?? null,
        inputEditable: !!input && !input.readOnly && !input.disabled,
        status: (
          head?.querySelector('[role="status"]')?.textContent ?? ""
        ).trim(),
      };
    },
    [ROWS, HUB],
  );
}

async function testHub(ctx) {
  const st = await ctx
    .api("/api/hub")
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  const origin = (u) => {
    try {
      return new URL(u).origin;
    } catch {
      return null;
    }
  };
  const company = [
    st?.team,
    String(st?.teamUrl ?? "")
      .split("/")
      .pop(),
  ];
  return (
    !!st?.connected &&
    !!ctx.hub?.url &&
    origin(st.url) === origin(ctx.hub.url) &&
    company.some((c) => /^gate-[a-z0-9-]+$/.test(c ?? ""))
  );
}

export async function run(ctx) {
  await ctx.goto(ctx.page, `/?settings=${HUB}`);
  const row = ctx.page.locator(`dialog[open] [data-entry="${HUB}"]`);
  await row.waitFor({ timeout: 15000 }).catch(() => {});
  const r = await readRow(ctx);
  await row.scrollIntoViewIfNeeded().catch(() => {});
  await ctx.shot(`hub-project-${ctx.browser}-${ctx.width}`);
  if (
    r.state !== "unlinked" ||
    ctx.browser !== ASKS_IN.browser ||
    ctx.width !== ASKS_IN.width
  )
    return r;
  if (!(await testHub(ctx))) return { ...r, ask: { testHub: false } };
  const name = `gate-271-${Date.now()}`;
  const form = ctx.page.locator(CREATE);
  await form.locator('[name="name"]').fill(name);
  await form.locator('button[type="submit"]').click();
  await ctx.until(
    async () => (await readRow(ctx)).status.includes(name),
    20000,
  );
  const seen = await readRow(ctx);
  await ctx.shot(`hub-project-asked-${ctx.browser}-${ctx.width}`);
  return { ...r, ask: { testHub: true, name, status: seen.status } };
}

export function expect(cells) {
  const states = cells.map(({ result }) => result.state);
  const shots = cells.map(
    ({ cell }) => `hub-project-${cell.browser}-${cell.width}.png`,
  );
  const d = cells
    .map(
      ({ cell, result: r }) =>
        `${cell.browser} ${cell.width}: ${r.row ? `${r.state}; picker ${r.picker}; offered "${r.createText}"; name "${r.inputValue}" editable ${r.inputEditable}${r.ask ? (r.ask.testHub ? `; typed ${r.ask.name}, then "${r.ask.status}"` : "; not the bed's test Hub: nothing created") : ""}` : "row missing"}`,
    )
    .join("; ");
  const offline = cells.every(({ result }) => result.state === "offline");
  const linked = cells.every(({ result }) => result.state === "linked");
  const first = offline
    ? {
        clause: clauses[0],
        ok: null,
        skip: "needs-hub",
        detail: `this install isn't connected to a Hub: ${d}`,
      }
    : linked
      ? {
          clause: clauses[0],
          ok: null,
          skip: "needs-unlinked-project",
          detail: `the project is already linked: ${d}`,
        }
      : {
          clause: clauses[0],
          ok:
            (cells.some(({ result: r }) => r.ask?.testHub === false) ||
              cells.some(({ result: r }) => r.ask?.testHub)) &&
            cells.every(
              ({ result: r }) =>
                r.row &&
                r.createSays === true &&
                !!r.inputValue &&
                (r.createText || "").endsWith(r.inputValue) &&
                r.inputEditable &&
                (!r.ask?.testHub ||
                  (!!r.ask.name && r.ask.status.includes(r.ask.name))),
            ),
          detail: d,
          evidence: [
            ...shots,
            ...cells
              .filter(({ result: r }) => r.ask?.testHub)
              .map(
                ({ cell }) =>
                  `hub-project-asked-${cell.browser}-${cell.width}.png`,
              ),
          ],
        };
  return [
    first,
    {
      clause: clauses[1],
      ok: null,
      skip: "person",
      detail: `Hub's Allow is an owner's act (states seen: ${[...new Set(states)].join(", ")})`,
    },
    {
      clause: clauses[2],
      ok: null,
      skip: "person",
      detail: "an owner's approval in Hub",
    },
    {
      clause: clauses[3],
      ok: null,
      skip: "person",
      detail: "the server agent's held write waits on the person's Allow",
    },
    {
      clause: clauses[4],
      ok: null,
      skip: "person",
      detail: "a person links the project and an owner allows it in Hub",
    },
  ];
}
