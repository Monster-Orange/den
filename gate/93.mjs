/* eslint-env browser */
export const issue = 93;
export const items = [93, 187];
export const clauses = [
  "a long question's row and a short one's both open on a click in the middle of the text",
  "no element named Open (Abrir, 開く) in any row, in en, es and ja",
  "Enter on the focused row opens it, with a focus ring and one accessible name",
  "the controls inside a row do not open the row",
  "a row that opens shows the pointer cursor over its text, its dot and its time (issue 187)",
];
export const matrix = { browsers: ["chromium", "webkit"], widths: [1280, 390] };
export const timeoutMs = 180000;

const WAIT_MS = 20000;
const LONG_Q =
  "Approve the direction for the tests? They run the checks each project already has, by layer and by environment, and nothing new.";
const SHORT_Q = "Ship it today?";
const OPEN_WORDS = /^(open|abrir|開く)$/i;
const AGENTS_LINK = {
  en: "Open in Agents",
  es: "Abrir en Agentes",
  ja: "エージェントで開く",
};

export function openHits(lang, rows) {
  return rows
    .map((r) =>
      r.peek && r.link === AGENTS_LINK[lang]
        ? r.text.replace(r.link, "")
        : r.text,
    )
    .filter((t) => /\b(Open|Abrir)\b|開く/.test(t));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function json(ctx, path, init) {
  const r = await ctx.api(path, init);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.json();
}
const post = (ctx, path, body) =>
  json(ctx, path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
async function ready(p) {
  await p.waitForSelector("#den-bell");
  try {
    await p.locator("#cl-overlay.open").waitFor({ timeout: 2500 });
    await p.click("#cl-close-btn");
    await p
      .locator("#cl-overlay.open")
      .waitFor({ state: "detached", timeout: 5000 });
  } catch {
    /* empty */
  }
}

const itemsOf = (groups) =>
  (groups ?? []).flatMap((g) =>
    (g.subjects ?? []).flatMap((s) => s.items ?? []),
  );
const mine = (a) => (subject) =>
  subject === `agent:${a.id}` ||
  subject === `agent:${a.name}` ||
  String(subject).endsWith(`:${a.name}`);

async function itemsFor(ctx, a, ok = (l) => l.length > 0) {
  const end = Date.now() + WAIT_MS;
  for (;;) {
    const b = await json(ctx, "/api/notifications");
    const l = [...itemsOf(b.groups), ...itemsOf(b.updates?.groups)].filter(
      (n) => mine(a)(n.subject),
    );
    if (ok(l) || Date.now() > end) return l;
    await sleep(500);
  }
}

async function turnEnd(a, answer) {
  await a.ctl.print(answer);
  await a.ctl.hook("Stop", {
    stop_hook_active: false,
    last_assistant_message: answer,
  });
}

async function stub(ctx, state, role) {
  const name = `gate93-${role}-${state.tag}`;
  const ctl = await ctx.agent(name);
  const a = { name, id: ctl?.id ?? name, ctl };
  state.made.push(a);
  const r = await ctl.start("tester");
  if (r && typeof r.code === "number" && r.code !== 0)
    throw new Error(
      `${name}: the bed refused to start it (agents.max_concurrent?): ${String(r.all ?? r.err ?? r.out ?? "").slice(0, 200)}`,
    );
  a.runMs = await ctl.running(20000);
  await ctl.sessionStart?.();
  return a;
}

export async function setup(ctx) {
  const settings = await json(ctx, "/api/settings");
  const state = {
    tag: Date.now().toString(36),
    made: [],
    finishedWasOn: settings?.bell_kinds?.finished === true,
    language: settings?.language ?? null,
  };
  try {
    return await prepare(ctx, state);
  } catch (e) {
    await teardown(ctx, state).catch((left) => ctx.log?.(left.message));
    throw e;
  }
}

async function prepare(ctx, state) {
  if (!state.finishedWasOn)
    await post(ctx, "/api/settings", { bell_kinds: { finished: true } });
  const long = await stub(ctx, state, "long");
  await long.ctl.askHuman(LONG_Q);
  const short = await stub(ctx, state, "short");
  await short.ctl.askHuman(SHORT_Q);
  const turns = await stub(ctx, state, "turns");
  for (let i = 0; i < 2; i++) {
    await turnEnd(turns, `Turn ${i + 1} done.`);
    const got = await itemsFor(ctx, turns, (l) => l.some((n) => !n.read));
    if (i === 0)
      for (const n of got.filter((n) => !n.read))
        await post(ctx, "/api/notifications/read", { id: n.id });
  }
  state.links = {};
  for (const [k, a, n] of [
    ["long", long, 1],
    ["short", short, 1],
    ["turns", turns, 1],
  ]) {
    const l = await itemsFor(ctx, a, (l) => l.length >= n);
    state.links[k] = l.find((x) => x.link)?.link ?? null;
  }
  return state;
}

const START = "/services";
const browserName = (ctx) =>
  typeof ctx.browser === "string"
    ? ctx.browser
    : (ctx.browser?.browserType?.().name?.() ?? "browser");

export const HEADER_WAIT_MS = 30000;

const underBell = (p) =>
  p
    .evaluate(() => {
      const b = document.getElementById("den-bell");
      const r = b?.getBoundingClientRect();
      const at = r
        ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
        : null;
      if (!at) return null;
      const [lead] =
        typeof at.className === "string" ? at.className.split(" ") : [];
      const cls = lead ? `.${lead}` : "";
      const name = at.id ? `#${at.id}` : `${at.tagName.toLowerCase()}${cls}`;
      return b.contains(at) ? `${name} (in the bell)` : name;
    })
    .catch(() => null);

const bellState = (p) =>
  p.evaluate(() => {
    const b = document.getElementById("den-bell");
    const pops = document.querySelectorAll("#den-bell-pop");
    const pop = pops[0];
    const r = pop?.getBoundingClientRect();
    const a = document.activeElement;
    return {
      url: location.pathname + location.search,
      ready: document.readyState,
      button: !!b,
      wired: b?.dataset.wired ?? null,
      expanded: b?.getAttribute("aria-expanded") ?? null,
      pops: pops.length,
      popHidden: pop ? pop.hidden : null,
      popBox: r ? [Math.round(r.width), Math.round(r.height)] : null,
      header: !!pop?.contains(document.getElementById("den-bell-h")),
      active: a ? a.id || a.tagName.toLowerCase() : null,
    };
  });

export async function openBell(ctx) {
  const p = ctx.page;
  await p.goto(new URL(START, ctx.url).href);
  await ready(p);
  const atClick = await underBell(p);
  await p.click("#den-bell");
  try {
    await p.locator("#den-bell-h").waitFor({ timeout: HEADER_WAIT_MS });
  } catch (e) {
    const [wait] = String(e?.message ?? e).split("\n");
    const state = await bellState(p).catch((err) => ({
      unreadable: String(err?.message ?? err).slice(0, 160),
    }));
    const shot = `bell-closed-${browserName(ctx)}-${ctx.width}`;
    await Promise.resolve()
      .then(() => ctx.shot?.(shot))
      .catch(() => null);
    const said = {
      ...state,
      atClick,
      errors: (p.__errs ?? []).slice(-3),
      shot,
      wait: wait.slice(0, 120),
    };
    throw new Error(
      `the bell's header didn't show ${HEADER_WAIT_MS / 1000} s after the click: ${JSON.stringify(said)}`,
    );
  }
  await p
    .locator("#den-bell-pop .den-bell-row, #den-bell-pop .den-bell-empty")
    .first()
    .waitFor();
}
const rowOf = (p, link) =>
  p.locator("#den-bell-pop .den-bell-row", {
    has: p.locator(`a[href="${link}"]`),
  });
const agentOf = (link) =>
  new URL(link, "http://den.invalid").searchParams.get("agent");

export async function shownPeek(p, link, ms = 5000) {
  const title = p
    .getByRole("dialog")
    .getByRole("heading", { name: agentOf(link), exact: true });
  try {
    await title.waitFor({ timeout: ms });
    return !left(p);
  } catch {
    return false;
  }
}
export async function stayedPut(p, ms = 1500) {
  if (await leftWithin(p, ms)) return false;
  return !(await p.locator("#den-peek").count());
}
const left = (p) => new URL(p.url()).pathname !== START;
async function leftWithin(p, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (left(p)) return true;
    await sleep(100);
  }
  return left(p);
}

const BOX_WAIT_MS = 10000;

export async function boxOf(ctx, row, el, tag) {
  try {
    await el.waitFor({ state: "visible", timeout: BOX_WAIT_MS });
  } catch {
    /* empty */
  }
  await el.scrollIntoViewIfNeeded?.({ timeout: BOX_WAIT_MS }).catch(() => {});
  let box = await el.boundingBox().catch(() => null);
  if (!box) {
    try {
      await el.waitFor({ state: "visible", timeout: BOX_WAIT_MS });
    } catch {
      /* empty */
    }
    box = await el.boundingBox().catch(() => null);
  }
  if (box) return { box };
  const html = await row
    .first()
    .evaluate((e) => e.outerHTML)
    .catch(() => null);
  const rows = await ctx.page
    .locator("#den-bell-pop .den-bell-row")
    .count()
    .catch(() => null);
  const shot = `nobox-${tag}-${browserName(ctx)}-${ctx.width}`;
  try {
    await ctx.shot?.(shot);
  } catch {
    /* empty */
  }
  return {
    box: null,
    detail: {
      html: html === null ? null : String(html).slice(0, 500),
      rows,
      shot,
    },
  };
}

export async function run(ctx, state) {
  const p = ctx.page;
  const seen = { width: ctx.width };

  seen.click = {};
  seen.cursor = {};
  for (const k of ["long", "short"]) {
    const link = state.links[k];
    if (!link) {
      seen.click[k] = { link: null };
      continue;
    }
    await openBell(ctx);
    const r = rowOf(p, link);
    const n = await r.count();
    let opened = false;
    let noBox;
    let under;
    if (n === 1) {
      const cur = await r
        .evaluate((row) => {
          const c = (el) =>
            el
              ? el.ownerDocument.defaultView.getComputedStyle(el).cursor
              : null;
          return {
            row: c(row.querySelector('[data-bell="open"]')),
            dot: c(row.querySelector('[aria-hidden="true"]')),
            time: c(row.querySelector("time")),
          };
        })
        .catch(() => null);
      if (cur && typeof cur === "object") seen.cursor[k] = cur;
      const m = await boxOf(ctx, r, r.locator(".den-bell-t, a").first(), k);
      if (m.box) {
        const { box } = m;
        const at = await p.evaluate(
          ([x, y]) => {
            const e = document.elementFromPoint(x, y);
            return `${x},${y} of ${innerWidth}x${innerHeight}: ${e ? e.outerHTML.slice(0, 120) : "nothing"}`;
          },
          [
            Math.round(box.x + box.width / 2),
            Math.round(box.y + box.height / 2),
          ],
        );
        await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        opened = await shownPeek(p, link);
        if (!opened) under = `${at}; url ${p.url()}`;
      } else noBox = m.detail;
    }
    let page = false;
    if (opened) {
      await openBell(ctx);
      await rowOf(p, link).locator('a[data-bell="page"]').click();
      page = (await leftWithin(p)) && p.url().includes(link);
    }
    seen.click[k] = {
      link,
      rows: n,
      opened,
      page,
      ...(noBox ? { noBox } : {}),
      ...(under ? { under } : {}),
    };
  }
  await ctx.shot?.(`bell-${browserName(ctx)}-${ctx.width}`);

  seen.names = {};
  try {
    for (const lang of ["en", "es", "ja"]) {
      await post(ctx, "/api/settings", { language: lang });
      await openBell(ctx);
      const u = p.locator('#den-bell-pop [data-bell="updates"]');
      if (await u.count())
        if ((await u.getAttribute("aria-expanded")) !== "true") await u.click();
      const names = await p.$$eval(
        "#den-bell-pop .den-bell-row a, #den-bell-pop .den-bell-row button",
        (els) =>
          els.map((e) =>
            (e.getAttribute("aria-label") ?? e.textContent ?? "").trim(),
          ),
      );
      const texts = await p.$$eval("#den-bell-pop .den-bell-row", (els) =>
        els.map((e) => ({
          text: e.textContent ?? "",
          peek: !!e.querySelector("[data-peek]"),
          link: e.querySelector('[data-bell="page"]')?.textContent?.trim(),
        })),
      );
      seen.names[lang] = {
        rows: texts.length,
        open: [
          ...names.filter((n) => OPEN_WORDS.test(n)),
          ...openHits(lang, texts),
        ],
      };
    }
  } finally {
    await post(ctx, "/api/settings", { language: state.language });
  }

  {
    const link = state.links.short;
    seen.keys = { link };
    if (link) {
      await p.goto(new URL(START, ctx.url).href);
      await ready(p);
      await p.focus("#den-bell");
      await p.keyboard.press("Enter");
      await p.locator("#den-bell-pop .den-bell-row").first().waitFor();
      const r = rowOf(p, link);
      const agents = await r
        .getByRole("link", { name: AGENTS_LINK.en, exact: true })
        .count();
      seen.keys.links = (await r.getByRole("link").count()) - agents;
      seen.keys.name = await r
        .locator("a")
        .first()
        .evaluate((a) =>
          (a.getAttribute("aria-label") ?? a.textContent ?? "").trim(),
        );
      let at = "";
      for (let i = 0; i < 40 && at !== link; i++) {
        await p.keyboard.press("Tab");
        at = await p.evaluate(() =>
          document.activeElement?.dataset.bell === "open"
            ? (document.activeElement.getAttribute("href") ?? "")
            : "",
        );
      }
      seen.keys.reached = at === link;
      seen.keys.ring = await p.evaluate(() => {
        const a = document.activeElement;
        const cs = getComputedStyle(a);
        return {
          visible: a.matches(":focus-visible"),
          style: cs.outlineStyle,
          width: parseFloat(cs.outlineWidth),
        };
      });
      if (seen.keys.reached) {
        await p.keyboard.press("Enter");
        seen.keys.opened = await shownPeek(p, link);
      }
    }
  }

  {
    const link = state.links.turns;
    seen.controls = { link, tried: [] };
    if (link) {
      await openBell(ctx);
      const u = p.locator('#den-bell-pop [data-bell="updates"]');
      if (
        (await u.count()) &&
        (await u.getAttribute("aria-expanded")) !== "true"
      )
        await u.click();
      const r = rowOf(p, link).first();
      const controls = await r.locator("button").count();
      seen.controls.count = controls;
      for (let i = 0; i < controls; i++) {
        for (const how of ["click", "Enter"]) {
          await openBell(ctx);
          const u2 = p.locator('#den-bell-pop [data-bell="updates"]');
          if (
            (await u2.count()) &&
            (await u2.getAttribute("aria-expanded")) !== "true"
          )
            await u2.click();
          const b = rowOf(p, link).first().locator("button").nth(i);
          const what = await b.getAttribute("data-bell");
          if (how === "click") await b.click();
          else {
            await b.focus();
            await p.keyboard.press("Enter");
          }
          const no = p.locator('#den-bell-pop [data-bell="ask-no"]');
          const stayed = await stayedPut(p);
          if (await no.count()) await no.click();
          seen.controls.tried.push({ what, how, stayed });
        }
      }
    }
  }
  return seen;
}

export async function teardown(ctx, state) {
  for (const a of state?.made ?? []) {
    try {
      for (const n of await itemsFor(ctx, a, () => true))
        if (!n.read) await post(ctx, "/api/notifications/read", { id: n.id });
    } catch {
      /* empty */
    }
    try {
      await a.ctl.stop?.();
      await (a.ctl.remove ?? a.ctl.dispose ?? a.ctl.close)?.call(a.ctl);
    } catch {
      /* empty */
    }
  }
  if (!state) return;
  const left = state.made.filter((a) => a.ctl.state?.()).map((a) => a.name);
  await post(ctx, "/api/settings", { language: state.language }).catch(
    () => {},
  );
  if (!state.finishedWasOn)
    await post(ctx, "/api/settings", { bell_kinds: { finished: null } }).catch(
      () => {},
    );
  if (left.length) throw new Error(`teardown: still there: ${left.join(", ")}`);
}

function rows(s, cell) {
  const tag = cell ? `${cell.browser ?? ""}-${cell.width ?? ""}` : "";
  const c = s?.click ?? {};
  const k = s?.keys ?? {};
  const t = s?.controls ?? {};
  const names = s?.names ?? {};
  const cur = s?.cursor ?? {};
  return [
    {
      clause: clauses[0],
      ok: [c.long, c.short].every((x) => !!x?.opened && !!x?.page),
      detail: `${tag} ${JSON.stringify(c)}`,
    },
    {
      clause: clauses[1],
      ok:
        ["en", "es", "ja"].every((l) => names[l]?.rows > 0) &&
        ["en", "es", "ja"].every((l) => names[l].open.length === 0),
      detail: `${tag} ${JSON.stringify(names)}`,
    },
    {
      clause: clauses[2],
      ok:
        k.links === 1 &&
        String(k.name ?? "").includes(SHORT_Q) &&
        !!k.reached &&
        k.ring?.visible === true &&
        k.ring?.style !== "none" &&
        k.ring?.width > 0 &&
        !!k.opened,
      detail: `${tag} ${JSON.stringify(k)}`,
    },
    t.count
      ? {
          clause: clauses[3],
          ok: t.tried.length > 0 && t.tried.every((x) => x.stayed),
          detail: `${tag} ${JSON.stringify(t)}`,
        }
      : { clause: clauses[3], ok: null, skip: "needs-row-controls" },
    {
      clause: clauses[4],
      ok: ["long", "short"].every(
        (k) =>
          cur[k] &&
          ["row", "dot", "time"].every((w) => cur[k][w] === "pointer"),
      ),
      detail: `${tag} ${JSON.stringify(cur)}`,
    },
  ];
}

export function expect(cells) {
  const list = Array.isArray(cells) ? cells : [{ result: cells }];
  const per = list.map((c) => rows(c?.result, c?.cell));
  const evidence = list
    .map((c) => c?.cell && `bell-${c.cell.browser}-${c.cell.width}`)
    .filter(Boolean);
  return clauses.map((clause, i) => {
    const got = per.map((r) => r[i]);
    if (got.every((r) => r.ok === null)) return got[0];
    const ran = got.filter((r) => r.ok !== null);
    return {
      clause,
      ok: ran.every((r) => r.ok === true),
      detail: ran.map((r) => r.detail).join(" | "),
      ...(i === 0 && evidence.length ? { evidence } : {}),
    };
  });
}
