/* eslint-env browser */
import { doctorChecks, readJson } from "./lib/read-json.mjs";
export const issue = 367;
export const clauses = [
  "the push timeout and time-to-live are rows in Settings › Notifications, with the same permissive defaults",
  "push services are given this install's https address (web.url) as the contact when one is set, otherwise a mailto fallback",
  "doctor says plainly when push may not reach phones because there is no https address, and what to set",
  "en/es/ja",
];
export const matrix = { browsers: ["chromium", "webkit"], widths: [1280] };
export const timeoutMs = 120000;
const ROWS = {
  "notifications.push_timeout": [1, 3600],
  "notifications.push_ttl": [0, 2419200],
};

export const readOnly = true;

const LOOP_HOST = (h) =>
  /^(localhost|.*\.localhost|127\..*|\[?::1\]?|0\.0\.0\.0)$/i.test(h);

const httpsOrigin = (u) => {
  try {
    const x = new URL(String(u ?? ""));
    return x.protocol === "https:" && !LOOP_HOST(x.hostname) ? x.origin : null;
  } catch {
    return null;
  }
};

export async function setup(ctx) {
  const w = await ctx.cli(["web", "url", "--json"]);
  const web = readJson(w, "web url", { codes: [0, 1] });
  const d = await ctx.cli(["doctor", "--json"]);
  const c = doctorChecks(d).find((x) => x?.id === "push_contact");
  return {
    webUrl: web?.url ?? null,
    push: c
      ? {
          status: c.status,
          code: c.code ?? null,
          contact: c.contact ?? null,
          subject: c.subject ?? null,
          settings: c.settings ?? null,
        }
      : null,
  };
}

const ROW = (id) => `dialog[open] [data-entry="${id}"]`;

export async function run(ctx, s) {
  await ctx.goto(ctx.page, "/?settings=notifications.push_timeout");
  await ctx.page
    .waitForSelector(ROW("notifications.push_timeout"), { timeout: 15000 })
    .catch(() => {});
  const rows = await ctx.page.evaluate(
    (ids) =>
      ids.map((id) => {
        const row = document.querySelector(`dialog[open] [data-entry="${id}"]`);
        const input = row?.querySelector('input[type="number"]');
        return {
          id,
          shown: !!row,
          value: input ? Number(input.value) : null,
          min: input ? Number(input.min) : null,
          max: input ? Number(input.max) : null,
        };
      }),
    Object.keys(ROWS),
  );
  await ctx.page
    .locator(ROW("notifications.push_timeout"))
    .scrollIntoViewIfNeeded()
    .catch(() => {});
  await ctx.shot(`push-rows-${ctx.browser}-${ctx.width}`);
  return { ...s, rows };
}

export function expect(cells) {
  const r0 = cells[0].result;
  const push = r0.push;
  const origin = httpsOrigin(r0.webUrl);
  const said = push
    ? `web.url ${r0.webUrl ?? "unset"}; push ${push.status} ${push.code}: ${push.contact} ${push.subject}${push.settings ? `, settings ${push.settings}` : ""}`
    : "doctor has no push line";
  return [
    {
      clause: clauses[0],
      ok: cells.every(({ result }) =>
        result.rows.every(
          (x) =>
            x.shown &&
            x.value !== null &&
            x.min === ROWS[x.id][0] &&
            x.max === ROWS[x.id][1],
        ),
      ),
      detail:
        cells
          .map(
            ({ cell, result }) =>
              `${cell.browser}: ${result.rows.map((x) => `${x.id} ${x.shown ? `${x.value} (${x.min}..${x.max})` : "missing"}`).join(", ")}`,
          )
          .join("; ") + " (defaults 30 s and 86400 s)",
      evidence: cells.map(
        ({ cell }) => `push-rows-${cell.browser}-${cell.width}.png`,
      ),
    },
    {
      clause: clauses[1],
      ok:
        !!push &&
        (origin
          ? push.contact === "https" && push.subject === origin
          : push.contact === "mailto" &&
            String(push.subject ?? "").startsWith("mailto:")),
      detail: said,
    },
    push?.status === "warn"
      ? {
          clause: clauses[2],
          ok:
            push.code === "mailto_fallback" &&
            push.settings === "/settings?q=web.url",
          detail: said,
        }
      : {
          clause: clauses[2],
          ok: null,
          skip: "needs-phone-subscription",
          detail: `needs a phone subscription; unit tests cover it (${said})`,
        },
    {
      clause: clauses[3],
      ok: null,
      skip: "needs-language-switch",
      detail: "reading es and ja means changing the bed's language setting",
    },
  ];
}
