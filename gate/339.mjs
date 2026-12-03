/* eslint-env browser */
import { readJson } from "./lib/read-json.mjs";
export const issue = 339;
export const clauses = [
  "`agents accounts` (list, add, set-token, order, remove) on the command line",
  "Settings › Agents shows the list per vendor: each token's status, Add account, Set sign-in token and reorder",
  "a token is never shown again after it is set",
  "no email appears in a store item name, a log or the UI",
  "the single token that exists today becomes account one",
];
export const matrix = { browsers: ["chromium", "webkit"], widths: [1280] };
export const timeoutMs = 120000;
const EMAIL = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i;
const TOKENISH = /\b(sk-[A-Za-z0-9_-]{12,}|[A-Za-z0-9_-]{40,})\b/;

export async function setup(ctx) {
  const l = ctx.cli(["agents", "accounts", "list", "--json"]);
  const list = readJson(l, "agents accounts list");
  return {
    code: l.code,
    out: JSON.stringify(list),
    err: String(l.err ?? ""),
    runtime: list?.runtime ?? null,
    accounts: Array.isArray(list?.accounts) ? list.accounts : null,
  };
}

const KEY = "agents.keep_running";

const SWITCH = `dialog[open] [data-entry="${KEY}|on"] input[role="switch"]`;
const LISTS = `dialog[open] [data-dn-row="list"][data-entry^="${KEY}.acct."]`;

async function keepNow(ctx) {
  const r = await ctx.api("/api/settings");
  const v = r.ok ? await r.json() : null;
  return {
    on: v?.keep_running_after_logout === true,
    unset: v?.keep_running_unset === true,
    service: v?.service_mode ?? null,
  };
}

function readLists(ctx) {
  return ctx.page.evaluate((key) => {
    const pane = document.querySelector(
      "dialog[open] section[data-pane]:not([hidden])",
    );
    const lists = [
      ...(pane?.querySelectorAll(
        `[data-dn-row="list"][data-entry^="${key}.acct."]`,
      ) ?? []),
    ];
    const blocks = lists.map((list) => {
      const runtime = list
        .getAttribute("data-entry")
        .slice(`${key}.acct.`.length);
      const addAct = `${key}|add|${runtime}`;
      const add = pane.querySelector(`[data-dn-action="${addAct}"]`);
      const accounts = [...(list?.querySelectorAll("li") ?? [])].map((li) => {
        const head = li.querySelector("[title]");
        const name = head?.getAttribute("title") ?? "";
        const up = li.querySelector(
          `[data-dn-action^="${key}|up|${runtime}|"]`,
        );
        const upAct = up?.getAttribute("data-dn-action") ?? "";
        const id = upAct.slice(`${key}|up|${runtime}|`.length);
        const formAct = `${key}|acct|${runtime}|${id}`;
        const form = pane.querySelector(`form[data-den-act="${formAct}"]`);
        const token = form?.querySelector('input[name="token"]');
        const downAct = `${key}|down|${runtime}|${id}`;
        return {
          status: (head?.textContent ?? "").replace(name, "").trim() || null,
          token: token?.type ?? null,
          tokenEmpty: !token?.value,
          save: !!form?.querySelector('button[type="submit"]'),
          reorder: !!up && !!li.querySelector(`[data-dn-action="${downAct}"]`),
        };
      });
      const shown = [list, add?.closest("[data-entry]")]
        .map((el) => el?.innerText ?? "")
        .join("\n");
      return { runtime, add: !!add, accounts, shown };
    });
    return {
      vendors: blocks.map((b) => ({
        runtime: b.runtime,
        add: b.add,
        accounts: b.accounts,
      })),
      text: blocks.map((b) => b.shown).join("\n"),
    };
  }, KEY);
}

async function flip(ctx, on) {
  const box = ctx.page.locator(SWITCH);
  if ((await box.isChecked()) === on) return;
  await box.click();
  await ctx.page.waitForSelector(LISTS, {
    state: on ? "visible" : "detached",
    timeout: 20000,
  });
}

export async function run(ctx, s) {
  const before = await keepNow(ctx);
  const out = { ...s, before, offShown: null, seen: { vendors: [], text: "" } };
  if (before.service && !before.on) return { ...out, service: before.service };
  await ctx.goto(ctx.page, `/?settings=${KEY}`);
  await ctx.page.waitForSelector(SWITCH, { timeout: 20000 });
  if (!before.on) out.offShown = await ctx.page.locator(LISTS).count();
  try {
    await flip(ctx, true);
    out.seen = await readLists(ctx);
    await ctx.page
      .locator(SWITCH)
      .scrollIntoViewIfNeeded()
      .catch(() => {});
    await ctx.shot(`accounts-${ctx.browser}-${ctx.width}`);
  } finally {
    if (!before.on) {
      await flip(ctx, false).catch((e) => {
        out.restoreError = String(e?.message ?? e).slice(0, 160);
      });
      if (before.unset)
        ctx.cli(["config", "rm", "agents.keep_running_after_logout"]);
    }
    out.after = await keepNow(ctx);
  }
  return out;
}

export function expect(cells) {
  const r0 = cells[0].result;
  const shots = cells.map(
    ({ cell }) => `accounts-${cell.browser}-${cell.width}.png`,
  );
  const acctOk = (a) =>
    a.status && a.token === "password" && a.tokenEmpty && a.save && a.reorder;
  return [
    {
      clause: clauses[0],
      ok: r0.code === 0 && !!r0.runtime?.id && (r0.accounts?.length ?? 0) > 0,
      detail: `agents accounts list --json: ${r0.code}; ${r0.accounts ? `${r0.runtime?.name} (${r0.runtime?.id}): ${r0.accounts.map((a) => `${a.id} ${a.label} ${a.tokenSet ? "token set" : "no token"}`).join(" / ")}` : r0.err.slice(0, 120)} (add, set-token, order and remove change accounts: not run)`,
    },
    cells.some(({ result: r }) => r.service)
      ? {
          clause: clauses[1],
          ok: null,
          skip: "needs-den-not-a-service",
          detail: `the bed runs Den as a ${cells.find(({ result: r }) => r.service).result.service} service: switching Keep running would reinstall it, so the gate leaves it`,
        }
      : {
          clause: clauses[1],
          ok: cells.every(
            ({ result: r }) =>
              (r.before.on || r.offShown === 0) &&
              r.seen.vendors.length > 0 &&
              r.seen.vendors.every((v) => v.add && v.accounts.every(acctOk)) &&
              !r.restoreError &&
              r.after?.on === r.before.on &&
              r.after?.unset === r.before.unset,
          ),
          detail: cells
            .map(
              ({ cell, result: r }) =>
                `${cell.browser}: ${r.before.on ? "Keep running was on" : `off: ${r.offShown} account list(s) shown`}; on: ${r.seen.vendors.map((v) => `${v.runtime} add ${v.add}, ${v.accounts.length} account(s) [${v.accounts.map((a) => a.status).join(", ")}]`).join("; ") || "no vendor list"}; after: ${r.restoreError ? `not switched back (${r.restoreError})` : r.after?.on === r.before.on && r.after?.unset === r.before.unset ? "back as it was" : `left ${JSON.stringify(r.after)} (was ${JSON.stringify(r.before)})`}`,
            )
            .join(" | "),
          evidence: shots,
        },
    {
      clause: clauses[2],
      ok:
        !TOKENISH.test(r0.out) &&
        cells.every(
          ({ result: r }) =>
            !TOKENISH.test(r.seen.text) &&
            r.seen.vendors.every((v) => v.accounts.every((a) => a.tokenEmpty)),
        ),
      detail:
        "the list and the page show status only; every token field is empty",
      evidence: shots,
    },
    {
      clause: clauses[3],
      ok:
        !EMAIL.test(r0.out) &&
        cells.every(({ result: r }) => !EMAIL.test(r.seen.text)),
      detail:
        "no email in `agents accounts list` or the Settings list (store item names and logs: not read here)",
    },
    {
      clause: clauses[4],
      ok: null,
      skip: "needs-upgrade-from-single-token",
      detail: "needs an install upgraded from a single sign-in token",
    },
  ];
}
