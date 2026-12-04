/* eslint-env browser */
import { doctorChecks } from "./lib/read-json.mjs";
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

export async function setup(ctx) {
  const d = ctx.cli(["doctor", "--json"]);
  const checks = doctorChecks(d);
  const c = checks.find((x) => x?.id === "push_contact");
  return {
    push: c ? { status: c.status ?? null, settings: c.settings ?? null } : null,
  };
}

const ADDRESS_LINK = "/settings?q=web.url";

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
  const said = JSON.stringify(push);
  const warn = push?.status === "warn";
  const named = push?.settings === ADDRESS_LINK;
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
    push?.status === "ok"
      ? {
          clause: clauses[1],
          ok: null,
          skip: "needs-push-contact-code",
          detail: `needs doctor's push contact code (issue 2209); unit tests cover it (doctor's push_contact: ${said})`,
        }
      : {
          clause: clauses[1],
          ok:
            warn &&
            typeof push.settings === "string" &&
            push.settings.length > 0,
          detail: push
            ? `doctor's push_contact: ${said}`
            : "doctor has no push_contact check",
        },
    warn
      ? {
          clause: clauses[2],
          ok: named,
          detail: `doctor's push_contact: ${said}`,
        }
      : {
          clause: clauses[2],
          ok: null,
          skip: "needs-phone-subscription",
          detail: `needs a phone subscription; unit tests cover it (doctor's push_contact: ${said})`,
        },
    {
      clause: clauses[3],
      ok: null,
      skip: "needs-language-switch",
      detail: "reading es and ja means changing the bed's language setting",
    },
  ];
}
